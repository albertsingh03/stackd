import { database } from "@/db/raw";
import { resolveOwner, unauthorized } from "@/lib/owner";
import { machineInput, machineKey, photoSchema, similarMachines, type MachineRow } from "@/lib/machines";
import { z } from "zod";
// Multi-user: every query is scoped by owner_id. Same rules as /api/workouts.
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const sameOrigin = (r: Request) => !!r.headers.get("origin") && r.headers.get("origin") === new URL(r.url).origin;
type Row = { id: string; gym: string; name: string; description: string; notes: string; revision: number; photo_thumb: string | null };
const out = (r: Row): MachineRow => ({ id: r.id, gym: r.gym, name: r.name, description: r.description, notes: r.notes, revision: r.revision, hasPhoto: !!r.photo_thumb, thumb: r.photo_thumb });
async function listMachines(owner: string) {
  const db = database();
  const rows = await db.prepare("SELECT id, gym, name, description, notes, revision, photo_thumb FROM machines WHERE owner_id = ? ORDER BY gym, name LIMIT 501").bind(owner).all<Row>();
  const links = await db.prepare("SELECT em.catalog_id, em.machine_id FROM exercise_machines em JOIN machines m ON m.id = em.machine_id WHERE m.owner_id = ? LIMIT 5001").bind(owner).all<{ catalog_id: string; machine_id: string }>();
  return { machines: rows.results.slice(0, 500).map(out), links: links.results.map(l => ({ catalogId: l.catalog_id, machineId: l.machine_id })) };
}
export async function GET(request: Request) {
  try {
    const owner = await resolveOwner(request, database()); if (!owner) return unauthorized();
    const id = new URL(request.url).searchParams.get("photo");
    if (id) {
      const r = await database().prepare("SELECT photo_full FROM machines WHERE id = ? AND owner_id = ?").bind(id, owner).first<{ photo_full: string | null }>();
      return json({ full: r?.photo_full ?? null });
    }
    return json(await listMachines(owner));
  } catch (e) { console.error("machine read failed", e); return json({ error: "Machines could not be loaded. Please retry." }, 503); }
}
const importBody = z.object({
  action: z.literal("import"),
  machines: z.array(z.object({ id: z.string().uuid(), gym: z.string().max(80), name: z.string().min(1).max(80) })).max(200),
  photos: z.array(z.object({ machineId: z.string().uuid() }).merge(photoSchema)).max(200).default([]),
  links: z.array(z.object({ catalogId: z.string().min(1).max(120), machineId: z.string().uuid() })).max(2000).default([]),
});
const linkBody = z.object({ action: z.enum(["link", "unlink"]), catalogId: z.string().min(1).max(120), machineId: z.string().uuid() });
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Request origin was not accepted." }, 403);
  try {
    const raw = await request.text();
    if (raw.length > 3_000_000) return json({ error: "Too large." }, 413);
    let body: unknown; try { body = JSON.parse(raw); } catch { return json({ error: "Invalid request." }, 400); }
    const db = database(), now = new Date().toISOString();
    const owner = await resolveOwner(request, db); if (!owner) return unauthorized();
    const link = linkBody.safeParse(body);
    if (link.success) {
      const { action, catalogId, machineId } = link.data;
      if (!(await db.prepare("SELECT id FROM machines WHERE id = ? AND owner_id = ?").bind(machineId, owner).first())) return json({ error: "Machine not found." }, 404);
      if (action === "link" && !(await db.prepare("SELECT id FROM exercise_catalog WHERE id = ? AND owner_id = ?").bind(catalogId, owner).first())) return json({ error: "Exercise not found." }, 404);
      await db.prepare(action === "link" ? "INSERT OR IGNORE INTO exercise_machines (catalog_id, machine_id) VALUES (?, ?)" : "DELETE FROM exercise_machines WHERE catalog_id = ? AND machine_id = ? AND machine_id IN (SELECT id FROM machines WHERE owner_id = ?)").bind(...(action === "link" ? [catalogId, machineId] : [catalogId, machineId, owner])).run();
      return json(await listMachines(owner));
    }
    // One-time, idempotent import of the machine data that used to live only in the phone's browser storage.
    const imp = importBody.safeParse(body);
    if (!imp.success) return json({ error: "Invalid request." }, 400);
    const { machines, photos, links } = imp.data, photoById = new Map(photos.map(p => [p.machineId, p]));
    const stmts = machines.map(m => db.prepare("INSERT OR IGNORE INTO machines (id, gym, name, name_key, description, notes, photo_thumb, photo_full, revision, created_at, updated_at, owner_id) VALUES (?, ?, ?, ?, '', '', ?, ?, 1, ?, ?, ?)")
      .bind(m.id, m.gym.trim(), m.name.trim().replace(/^dumbell\b/i, "Dumbbell"), machineKey(m.name), photoById.get(m.id)?.thumb ?? null, photoById.get(m.id)?.full ?? null, now, now, owner));
    stmts.push(...links.map(l => db.prepare("INSERT OR IGNORE INTO exercise_machines (catalog_id, machine_id) SELECT ?, id FROM machines WHERE id = ? AND owner_id = ?").bind(l.catalogId, l.machineId, owner)));
    stmts.push(db.prepare("INSERT INTO migration_log (at, kind, detail) VALUES (?, 'machine-import', ?)").bind(now, JSON.stringify({ machines: machines.length, photos: photos.length, links: links.length })));
    await db.batch(stmts);
    return json(await listMachines(owner));
  } catch (e) {
    console.error("machine write failed", e);
    if (String(e).includes("UNIQUE constraint")) return json({ error: "A machine with that gym and name already exists." }, 409);
    return json({ error: "Machine could not be saved. Please retry." }, 503);
  }
}
export async function PUT(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Request origin was not accepted." }, 403);
  try {
    const raw = await request.text();
    if (raw.length > 700_000) return json({ error: "Photo is too large." }, 413);
    let body: unknown; try { body = JSON.parse(raw); } catch { return json({ error: "Invalid request." }, 400); }
    const p = machineInput.safeParse(body);
    if (!p.success) return json({ error: "Check the machine name (1 to 80 characters), description and photo." }, 400);
    const owner = await resolveOwner(request, database()); if (!owner) return unauthorized();
    const m = p.data, db = database(), now = new Date().toISOString(), key = machineKey(m.name);
    if (!key) return json({ error: "Use letters or numbers in the name." }, 400);
    const all = (await db.prepare("SELECT id, gym, name FROM machines WHERE owner_id = ? LIMIT 501").bind(owner).all<{ id: string; gym: string; name: string }>()).results;
    const near = similarMachines(m.name, m.gym, all, m.id);
    const exact = near.find(n => n.exact);
    if (exact) return json({ error: "That machine already exists.", existing: exact.machine }, 409);
    if (near.length && !m.confirmDifferent) return json({ error: "Similar machines exist. Use one of them, or confirm this is a different machine.", suggestions: near.map(n => n.machine) }, 409);
    const id = m.id ?? crypto.randomUUID();
    if (!m.id) {
      await db.prepare("INSERT INTO machines (id, gym, name, name_key, description, notes, photo_thumb, photo_full, revision, created_at, updated_at, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)")
        .bind(id, m.gym, m.name, key, m.description, m.notes, m.photo?.thumb ?? null, m.photo?.full ?? null, now, now, owner).run();
    } else {
      const cur = await db.prepare("SELECT revision FROM machines WHERE id = ? AND owner_id = ?").bind(id, owner).first<{ revision: number }>();
      if (!cur) return json({ error: "Machine not found." }, 404);
      if (m.revision !== undefined && m.revision !== cur.revision) return json({ error: "This machine changed elsewhere. Reload and try again." }, 409);
      const photoSql = m.photo === undefined ? "" : ", photo_thumb = ?, photo_full = ?";
      const args: unknown[] = [m.gym, m.name, key, m.description, m.notes, now];
      if (m.photo !== undefined) args.push(m.photo?.thumb ?? null, m.photo?.full ?? null);
      await db.prepare(`UPDATE machines SET gym = ?, name = ?, name_key = ?, description = ?, notes = ?, updated_at = ?${photoSql}, revision = revision + 1 WHERE id = ? AND owner_id = ?`).bind(...args, id, owner).run();
    }
    return json(await listMachines(owner));
  } catch (e) {
    console.error("machine save failed", e);
    if (String(e).includes("UNIQUE constraint")) return json({ error: "A machine with that gym and name already exists." }, 409);
    return json({ error: "Machine could not be saved. Please retry." }, 503);
  }
}
const photoUpdate = z.object({ id: z.string().uuid(), revision: z.number().int().positive(), photo: photoSchema }).strict();
/** Update only the photo. The owner/revision predicate makes stale writes atomic. */
export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Request origin was not accepted." }, 403);
  try {
    const raw = await request.text();
    if (raw.length > 350_000) return json({ error: "Photo is too large." }, 413);
    let body: unknown; try { body = JSON.parse(raw); } catch { return json({ error: "Invalid request." }, 400); }
    const parsed = photoUpdate.safeParse(body);
    if (!parsed.success) return json({ error: "Could not use that photo." }, 400);
    const db = database(), owner = await resolveOwner(request, db);
    if (!owner) return unauthorized();
    const { id, revision, photo } = parsed.data;
    const res = await db.prepare("UPDATE machines SET photo_thumb = ?, photo_full = ?, updated_at = ?, revision = revision + 1 WHERE id = ? AND owner_id = ? AND revision = ?")
      .bind(photo.thumb, photo.full, new Date().toISOString(), id, owner, revision).run();
    if (!res.meta.changes) return json({ error: "This machine changed or is no longer available. Reopen its photo and try again." }, 409);
    return json(await listMachines(owner));
  } catch (e) { console.error("machine photo save failed", e); return json({ error: "Photo could not be saved. Please retry." }, 503); }
}
export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Request origin was not accepted." }, 403);
  try {
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "Invalid machine." }, 400);
    const db = database();
    const owner = await resolveOwner(request, db); if (!owner) return unauthorized();
    if (!(await db.prepare("SELECT id FROM machines WHERE id = ? AND owner_id = ?").bind(id, owner).first())) return json({ error: "Machine not found." }, 404);
    const used = await db.prepare("SELECT count(DISTINCT workouts.id) AS n FROM workouts, json_each(workouts.exercises) AS j WHERE workouts.owner_id = ? AND json_extract(j.value, '$.machineId') = ?").bind(owner, id).first<{ n: number }>();
    if (used && used.n > 0) return json({ error: `This machine is used in ${used.n} workout${used.n === 1 ? "" : "s"}. Rename it instead; history keeps pointing to it.` }, 409);
    await db.batch([db.prepare("DELETE FROM exercise_machines WHERE machine_id = ?").bind(id), db.prepare("DELETE FROM machines WHERE id = ? AND owner_id = ?").bind(id, owner)]);
    return json(await listMachines(owner));
  } catch (e) { console.error("machine delete failed", e); return json({ error: "Machine could not be deleted." }, 503); }
}
