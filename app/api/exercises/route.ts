import { database } from "@/db/raw";
import { resolveOwner, unauthorized } from "@/lib/owner";
import { exerciseNames } from "@/lib/workouts";
import { exerciseKey, exerciseMatches, type CatalogExercise } from "@/lib/exercise-catalog";
import { EQUIPMENT, clusterNames, movementKey, parseExerciseName, type Equipment } from "@/lib/catalog-cleanup";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
// Per-user catalog: every query is scoped by owner_id. Initialization is explicit POST, separate from schema migrations.
async function readCatalog(owner: string) {
  const rows = await database().prepare("SELECT id, name, normalized_key, movement, equipment, note, kind FROM exercise_catalog WHERE owner_id = ? ORDER BY name LIMIT 2001").bind(owner).all<CatalogExercise>();
  if (rows.results.length > 2000) throw new Error("Catalog capacity exceeded");
  return rows.results;
}
export async function GET(request: Request) {
  try { const owner = await resolveOwner(request, database()); if (!owner) return unauthorized(); return json({ exercises: await readCatalog(owner) }); }
  catch { return json({ error: "Exercise database unavailable. Please retry." }, 503); }
}
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Request origin was not accepted." }, 403);
  try {
    const raw = await request.text();
    if (raw.length > 1000) return json({ error: "Request too large." }, 413);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: "Invalid request." }, 400); }
    if (!body || typeof body !== "object") return json({ error: "Invalid request." }, 400);
    const owner = await resolveOwner(request, database()); if (!owner) return unauthorized();
    let catalog = await readCatalog(owner);
    if (body.action === "initialize") {
      if (!catalog.length) {
        const legacy = await database().prepare("SELECT DISTINCT json_extract(j.value, '$.name') AS name FROM workouts, json_each(workouts.exercises) AS j WHERE workouts.owner_id = ? LIMIT 2001").bind(owner).all<{ name: string }>();
        if (legacy.results.length > 1900) return json({ error: "Exercise database needs an import review." }, 409);
        const names = [...exerciseNames, ...legacy.results.map(r => r.name)].filter(n => typeof n === "string" && n.trim() && n.length <= 80);
        // One atomic batch: a failed initialization leaves no half-imported catalog.
        await database().batch(names.map(name => database().prepare("INSERT INTO exercise_catalog (id, name, normalized_key, owner_id) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING").bind(crypto.randomUUID(), name.trim(), exerciseKey(name), owner)));
        catalog = await readCatalog(owner);
      }
      return json({ exercises: catalog });
    }
    if (body.action === "cleanup-plan" || body.action === "cleanup-apply") {
      const rows = catalog.map(c => { const p = parseExerciseName(c.name); return { id: c.id, name: c.name, stored: c.equipment ?? null, movement: p.movement, equipment: p.equipment, suggested: p.suggested, detail: p.detail }; });
      const ready = rows.filter(r => !r.stored && r.equipment);
      const needsReview = rows.filter(r => !r.stored && !r.equipment);
      const dupes = clusterNames(rows.filter(r => r.equipment || r.stored), r => r.movement, (a, b) => (a.stored ?? a.equipment) === (b.stored ?? b.equipment)).filter(c => c.merge.length || c.review.length)
        .map(c => ({ keep: c.keep.name, merge: c.merge.map(m => m.name), review: c.review.map(m => m.name) }));
      const byMove = new Map<string, typeof rows>();
      for (const r of rows) { const k = movementKey(r.movement); byMove.set(k, [...(byMove.get(k) ?? []), r]); }
      const sameMovement = [...byMove.values()].filter(g => g.length > 1).map(g => g.map(r => r.name));
      if (body.action === "cleanup-apply") {
        const now = new Date().toISOString();
        await database().batch([
          ...ready.map(r => database().prepare("UPDATE exercise_catalog SET movement = ?, equipment = ? WHERE id = ? AND owner_id = ? AND equipment IS NULL").bind(r.movement, r.equipment, r.id, owner)),
          database().prepare("INSERT INTO migration_log (at, kind, detail) VALUES (?, 'catalog-equipment', ?)").bind(now, JSON.stringify({ filled: ready.map(r => ({ id: r.id, name: r.name, movement: r.movement, equipment: r.equipment })), review: needsReview.map(r => r.id) })),
        ]);
        catalog = await readCatalog(owner);
      }
      return json({ exercises: catalog, plan: { fill: ready.map(r => ({ id: r.id, name: r.name, movement: r.movement, equipment: r.equipment, detail: r.detail })), review: needsReview.map(r => ({ id: r.id, name: r.name, movement: r.movement, suggested: r.suggested ?? null })), duplicates: dupes, sameMovement: sameMovement } });
    }
    if (body.action === "set-note") {
      if (typeof body.catalogId !== "string" || typeof body.note !== "string" || body.note.length > 600) return json({ error: "Invalid note." }, 400);
      if (!catalog.some(c => c.id === body.catalogId)) return json({ error: "Exercise not found." }, 404);
      await database().prepare("UPDATE exercise_catalog SET note = ? WHERE id = ? AND owner_id = ?").bind(body.note.trim() || null, body.catalogId, owner).run();
      return json({ exercises: await readCatalog(owner) });
    }
    if (body.action === "set-kind") {
      if (typeof body.catalogId !== "string" || !["weight", "bodyweight", "time", "weight_time"].includes(body.kind)) return json({ error: "Invalid type." }, 400);
      if (!catalog.some(c => c.id === body.catalogId)) return json({ error: "Exercise not found." }, 404);
      await database().prepare("UPDATE exercise_catalog SET kind = ? WHERE id = ? AND owner_id = ?").bind(body.kind, body.catalogId, owner).run();
      return json({ exercises: await readCatalog(owner) });
    }
    if (body.action === "set-equipment") {
      const eq = body.equipment as Equipment;
      if (typeof body.catalogId !== "string" || !EQUIPMENT.includes(eq)) return json({ error: "Invalid equipment." }, 400);
      const row = catalog.find(c => c.id === body.catalogId);
      if (!row) return json({ error: "Exercise not found." }, 404);
      await database().prepare("UPDATE exercise_catalog SET movement = COALESCE(movement, ?), equipment = ? WHERE id = ? AND owner_id = ?").bind(parseExerciseName(row.name).movement, eq, row.id, owner).run();
      return json({ exercises: await readCatalog(owner) });
    }
    if (!catalog.length) return json({ error: "Load the exercise database before creating an exercise." }, 409);
    if (typeof body.name !== "string" || body.name.trim().length < 3 || body.name.trim().length > 80 || !exerciseKey(body.name)) return json({ error: "Use an exercise name between 3 and 80 characters." }, 400);
    const name = body.name.trim().replace(/\s+/g, " "), key = exerciseKey(name);
    const matches = exerciseMatches(name, catalog);
    const exact = matches.find(m => m.exact);
    if (exact) return json({ exercise: exact.exercise, reused: true });
    const similar = matches.filter(m => m.similar).map(m => m.exercise);
    if (similar.length && body.confirmDifferent !== true) return json({ error: "Similar exercises already exist. Review these before creating a different exercise.", suggestions: similar }, 409);
    if (catalog.length >= 2000) return json({ error: "Exercise database is full. Please review existing exercises." }, 409);
    const inserted = await database().prepare("INSERT INTO exercise_catalog (id, name, normalized_key, owner_id, kind) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id, name, normalized_key, kind").bind(crypto.randomUUID(), name, key, owner, body.kind === "bodyweight" || body.kind === "time" || body.kind === "weight_time" ? body.kind : null).first<CatalogExercise>();
    // A racing exact creation reuses the unique canonical row.
    const exercise = inserted ?? await database().prepare("SELECT id, name, normalized_key, kind FROM exercise_catalog WHERE normalized_key = ? AND owner_id = ?").bind(key, owner).first<CatalogExercise>();
    return json({ exercise, reused: !inserted });
  } catch { return json({ error: "Exercise could not be saved. Your search is kept; please retry." }, 503); }
}
