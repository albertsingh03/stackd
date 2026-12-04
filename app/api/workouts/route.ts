import { database } from "@/db/raw";
import { resolveOwner, unauthorized } from "@/lib/owner";
import { exerciseKey } from "@/lib/exercise-catalog";
import { closedSegment, hasSetInput, sameBlock } from "@/lib/machine-segments";
import { workoutSchema, type Exercise } from "@/lib/workouts";
// Multi-user: every handler resolves the signed-in owner first (401 otherwise) and scopes every query by owner_id.
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const sameOrigin = (r: Request) => !!r.headers.get("origin") && r.headers.get("origin") === new URL(r.url).origin;
type Row = { id: string; name: string; started_at: string; completed_at: string | null; revision: number; exercises: string; timer: string | null };
const decode = (r: Row) => ({ id: r.id, name: r.name, startedAt: r.started_at, completedAt: r.completed_at, revision: r.revision, exercises: JSON.parse(r.exercises), ...(r.timer ? { timer: JSON.parse(r.timer) } : {}) });
export async function GET(request: Request) {
  try {
    const owner = await resolveOwner(request, database()); if (!owner) return unauthorized();
    const cursor = new URL(request.url).searchParams.get("cursor") || "";
    const result = await database().prepare("SELECT id, name, started_at, completed_at, revision, exercises, timer FROM workouts WHERE owner_id = ? AND id > ? ORDER BY id LIMIT 101").bind(owner, cursor).all<Row>();
    const rows = result.results.slice(0, 100);
    return json({ workouts: rows.map(decode), nextCursor: result.results.length > 100 ? rows[rows.length - 1].id : null });
  } catch (error) {
    console.error("workout read failed", error);
    return json({ error: "Your workouts could not be loaded. Please try again." }, 503);
  }
}
export async function PUT(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Request origin was not accepted." }, 403);
  try {
    const owner = await resolveOwner(request, database()); if (!owner) return unauthorized();
    const raw = await request.text();
    if (raw.length > 100_000) return json({ error: "This workout is too large to save." }, 413);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return json({ error: "Invalid workout data." }, 400); }
    const parsed = workoutSchema.safeParse(body);
    if (!parsed.success) return json({ error: "Check your workout: use valid weights, reps, and exercise names." }, 400);
    const w = parsed.data, exercises = JSON.stringify(w.exercises), timer = w.timer ? JSON.stringify(w.timer) : null, db = database();
    const existing = await db.prepare("SELECT id, name, started_at, completed_at, revision, exercises, timer FROM workouts WHERE id = ? AND owner_id = ?").bind(w.id, owner).first<Row>();
    // A lost response can be retried without duplicating a set or incrementing twice.
    if (existing && existing.revision === w.revision + 1 && existing.name === w.name && existing.started_at === w.startedAt && existing.completed_at === w.completedAt && existing.exercises === exercises && existing.timer === timer) return json({ workout: decode(existing) });
    if ((!existing && w.revision !== 0) || (existing && (existing.revision !== w.revision || existing.started_at !== w.startedAt))) return json({ error: "This workout changed in another tab or device. Your local edits are kept. Export them before reloading." }, 409);
    if (existing?.completed_at && !w.completedAt) return json({ error: "A finished workout cannot be reopened. Start a new session." }, 409);
    // Old records keep their historical labels. New names must use the master catalog.
    const oldExercises: Exercise[] = existing ? JSON.parse(existing.exercises) : [];
    for (const exercise of w.exercises) {
      const previous = oldExercises.find(e => e.id === exercise.id);
      if (previous && previous.blockId!==exercise.blockId) return json({ error: "Workout block identity cannot change after it is saved." }, 409);
      if (previous?.catalogId && previous.catalogId !== exercise.catalogId) return json({ error: "The exercise database identity changed. Your local edits were not applied." }, 409);
      if (previous && (existing?.completed_at || hasSetInput(previous)) && (previous.machineId !== exercise.machineId || previous.setup !== exercise.setup)) return json({ error: "A machine cannot be changed for sets already entered. Start a new exercise to log on another machine." }, 409);
      if (previous?.name === exercise.name && previous.catalogId === exercise.catalogId) continue;
      const canonical = await db.prepare("SELECT id, name FROM exercise_catalog WHERE normalized_key = ? AND owner_id = ?").bind(exerciseKey(exercise.name), owner).first<{ id: string; name: string }>();
      // Repeat may preserve a legacy label; it must refer to an existing normalized master.
      if (!canonical || (exercise.catalogId && (exercise.catalogId !== canonical.id || exercise.name !== canonical.name))) return json({ error: "Choose an exercise from the database, or create it through exercise search first." }, 400);
    }
    for (const [index, previous] of oldExercises.entries()) {
      const incomingIndex = w.exercises.findIndex(e => e.id === previous.id);
      const alreadyClosed = oldExercises.slice(index + 1).some(e => sameBlock(previous, e));
      const becomingClosed = incomingIndex >= 0 && closedSegment(w,incomingIndex);
      const incoming = w.exercises[incomingIndex];
      const kept = incoming && previous.sets.length === incoming.sets.length && previous.sets.every((s, j) => {
        const v = incoming.sets[j]; return v.id === s.id && v.weight === s.weight && v.reps === s.reps && v.done === s.done;
      });
      if ((alreadyClosed && !becomingClosed) || ((alreadyClosed || (becomingClosed && hasSetInput(previous))) && !kept)) {
        return json({ error: "Earlier setup sets cannot be rewritten during a machine switch." }, 409);
      }
    }
    let saved: Row | null;
    if (!existing) {
      saved = await db.prepare("INSERT INTO workouts (id, name, started_at, completed_at, active_slot, revision, exercises, timer, owner_id) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING *").bind(w.id, w.name, w.startedAt, w.completedAt, w.completedAt ? null : 1, exercises, timer, owner).first<Row>();
    } else {
      saved = await db.prepare("UPDATE workouts SET name = ?, completed_at = ?, active_slot = ?, revision = revision + 1, exercises = ?, timer = ? WHERE id = ? AND revision = ? AND owner_id = ? RETURNING *").bind(w.name, w.completedAt, w.completedAt ? null : 1, exercises, timer, w.id, w.revision, owner).first<Row>();
    }
    if (!saved) return json({ error: "This workout changed elsewhere. Export your local edits before reloading." }, 409);
    return json({ workout: decode(saved) });
  } catch (error) {
    console.error("workout save failed", error);
    // Database trigger rejects a delayed initial save even if an older server
    // writer races this request. Do not turn other database failures into conflicts.
    if (String(error).includes("STACKD_WORKOUT_ID_RETIRED")) return json({ error: "This workout was deleted. Your local edits are kept. Export them before starting a new session." }, 409);
    if (String(error).includes("UNIQUE constraint")) return json({ error: "Another workout is already open. Export your local draft, then reload to resume it." }, 409);
    return json({ error: "Not saved yet. Your edits are kept here. Check your connection and retry." }, 503);
  }
}
export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Request origin was not accepted." }, 403);
  try { if (!(await resolveOwner(request, database()))) return unauthorized(); } catch { return json({ error: "Workout could not be deleted. Please retry." }, 503); }
  const url = new URL(request.url), id = url.searchParams.get("id"), revision = Number(url.searchParams.get("revision"));
  if (!id || !Number.isInteger(revision) || revision < 1) return json({ error: "Invalid workout." }, 400);
  try {
    const db = database();
    const owner = await resolveOwner(request, db); if (!owner) return unauthorized();
    const result = await db.prepare("DELETE FROM workouts WHERE id = ? AND revision = ? AND owner_id = ? RETURNING id").bind(id, revision, owner).first();
    // A committed delete may lose its response. Absence already satisfies the
    // request; an existing identity still requires its exact current revision.
    if (!result && await db.prepare("SELECT id FROM workouts WHERE id = ? AND owner_id = ?").bind(id, owner).first()) return json({ error: "This workout changed elsewhere. Reload before deleting it." }, 409);
    return json({ deleted: true });
  } catch (error) {
    console.error("workout delete failed", error);
    return json({ error: "Workout could not be deleted. Please retry." }, 503);
  }
}
// Correct a FINISHED workout: sets, weights, reps, machine, exercises and name. Start/finish times and identity stay fixed.
// Every change is revision-checked like a normal save, and the previous version is kept in workout_edit_log inside the same batch.
export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Request origin was not accepted." }, 403);
  try {
    const owner = await resolveOwner(request, database()); if (!owner) return unauthorized();
    const raw = await request.text();
    if (raw.length > 100_000) return json({ error: "This workout is too large to save." }, 413);
    let body: unknown; try { body = JSON.parse(raw); } catch { return json({ error: "Invalid workout data." }, 400); }
    const parsed = workoutSchema.safeParse(body);
    if (!parsed.success) return json({ error: "Check your workout: use valid weights, reps, and exercise names. At least one set must stay logged." }, 400);
    const w = parsed.data, db = database();
    const existing = await db.prepare("SELECT id, name, started_at, completed_at, revision, exercises, timer FROM workouts WHERE id = ? AND owner_id = ?").bind(w.id, owner).first<Row>();
    if (!existing) return json({ error: "Workout not found." }, 404);
    if (!existing.completed_at) return json({ error: "Only a finished workout is edited this way." }, 409);
    if (existing.revision !== w.revision) return json({ error: "This workout changed elsewhere. Reload before editing." }, 409);
    if (existing.started_at !== w.startedAt || existing.completed_at !== w.completedAt) return json({ error: "Start and finish times cannot be changed here." }, 400);
    const previousExercises: Exercise[] = JSON.parse(existing.exercises);
    const knownMachines = new Set((await db.prepare("SELECT id FROM machines WHERE owner_id = ? LIMIT 501").bind(owner).all<{ id: string }>()).results.map(r => r.id));
    for (const e of w.exercises) {
      const prev = previousExercises.find(p => p.id === e.id);
      if (prev?.catalogId && prev.catalogId !== e.catalogId) return json({ error: "The exercise identity cannot change. Add a new exercise instead." }, 409);
      if (e.machineId && e.machineId !== prev?.machineId && !knownMachines.has(e.machineId)) return json({ error: "That machine does not exist." }, 400);
      if (prev && prev.name === e.name && prev.catalogId === e.catalogId) continue;
      const canonical = await db.prepare("SELECT id, name FROM exercise_catalog WHERE normalized_key = ? AND owner_id = ?").bind(exerciseKey(e.name), owner).first<{ id: string; name: string }>();
      if (!canonical || (e.catalogId && (e.catalogId !== canonical.id || e.name !== canonical.name))) return json({ error: "Choose an exercise from the database, or create it through exercise search first." }, 400);
    }
    const now = new Date().toISOString();
    const timer = w.timer ? JSON.stringify(w.timer) : null;
    const results = await db.batch([
      db.prepare("INSERT INTO workout_edit_log (workout_id, at, revision, before_json) VALUES (?, ?, ?, ?)").bind(existing.id, now, existing.revision, JSON.stringify({ name: existing.name, exercises: JSON.parse(existing.exercises), timer: existing.timer ? JSON.parse(existing.timer) : null })),
      db.prepare("UPDATE workouts SET name = ?, revision = revision + 1, exercises = ?, timer = ? WHERE id = ? AND revision = ? AND owner_id = ? AND completed_at IS NOT NULL RETURNING *").bind(w.name, JSON.stringify(w.exercises), timer, w.id, w.revision, owner),
    ]);
    const saved = (results[1].results as Row[])[0];
    if (!saved) return json({ error: "This workout changed elsewhere. Reload before editing." }, 409);
    return json({ workout: decode(saved) });
  } catch (error) {
    console.error("workout edit failed", error);
    return json({ error: "Not saved yet. Your edits are kept here. Check your connection and retry." }, 503);
  }
}
