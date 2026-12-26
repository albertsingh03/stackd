import { z } from "zod";
export const gripSchema = z.enum(["overhand", "underhand", "neutral", "mixed", "hook", "wide-overhand", "close-neutral"]);
export type Grip = z.infer<typeof gripSchema>;
export const GRIP_LABEL: Record<Grip, string> = {
  overhand: "Overhand", underhand: "Underhand", neutral: "Neutral", mixed: "Mixed grip", hook: "Hook grip",
  "wide-overhand": "Wide overhand", "close-neutral": "Close neutral",
};
export const setTypeSchema = z.enum(["normal", "warmup", "drop", "failure"]);
export const setSchema = z.object({
  id: z.string().uuid(),
  weight: z.string().max(10).refine(v => v === "" || (/^\d*(\.\d*)?$/.test(v) && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 2000)),
  reps: z.string().max(5).refine(v => v === "" || (/^\d+$/.test(v) && Number(v) <= 86400)),
  done: z.boolean(),
  type: setTypeSchema.optional(),
}).refine(s => !s.done || (s.weight.trim() !== "" && Number.isFinite(Number(s.weight)) && s.reps !== "" && Number(s.reps) > 0), { message: "Completed sets need a weight and at least one rep." });
export const timerSchema = z.object({
  elapsedMs: z.number().finite().nonnegative().nullable(),
  runningSince: z.string().datetime().nullable(),
  lastActivityAt: z.string().datetime().nullable(),
}).refine(t => !t.runningSince || (!!t.lastActivityAt && t.lastActivityAt >= t.runningSince), { message: "Invalid session timer." });
export const workoutSchema = z.object({
  id: z.string().uuid(), name: z.string().trim().min(1).max(80),
  startedAt: z.string().datetime(), completedAt: z.string().datetime().nullable(),
  revision: z.number().int().nonnegative(),
  timer: timerSchema.optional(),
  exercises: z.array(z.object({ catalogId: z.string().min(1).max(120).regex(/^[a-zA-Z0-9_-]+$/).optional(), machineId: z.string().uuid().optional(), blockId: z.string().uuid().optional(), machineDefault: z.literal(true).optional(), machineSelectedAt: z.number().int().nonnegative().optional(), kind: z.enum(["bodyweight", "time", "weight_time"]).optional(), id: z.string().uuid(), name: z.string().trim().min(1).max(80), setup: z.string().trim().min(1).max(80).optional(), grip: gripSchema.optional(), sets: z.array(setSchema).max(30) }).refine(e => (!e.machineId || !!e.setup) && (!(e.machineDefault || e.machineSelectedAt !== undefined) || !!e.machineId) && !(e.machineDefault && e.machineSelectedAt !== undefined), { message: "Invalid machine selection metadata." })).max(30),
}).refine(w => {
  const anchors = new Map<string, { index:number; catalogId?:string; name:string }>();
  for(const [i,e] of w.exercises.entries()) {
    if(!e.blockId) continue; // old workouts retain their existing representation.
    const anchor = anchors.get(e.blockId);
    if(!anchor) {
      if(e.blockId!==e.id) return false;
      anchors.set(e.blockId,{index:i,catalogId:e.catalogId,name:e.name});
    } else {
      if(anchor.index!==i-1 || (anchor.catalogId && e.catalogId ? anchor.catalogId!==e.catalogId : anchor.name!==e.name)) return false;
      anchor.index=i;
    }
  }
  return true;
},{message:"Workout blocks require contiguous segments with the same verified movement."}).refine(w => !w.completedAt || (w.completedAt >= w.startedAt && w.exercises.some(e => e.sets.some(s => s.done))), { message: "Finish at least one set before completing your workout." });
export type Workout = z.infer<typeof workoutSchema>;
export type Exercise = Workout["exercises"][number];
export type LiftSet = Exercise["sets"][number];
export const newWorkoutSet = (): LiftSet => ({ id: crypto.randomUUID(), weight: "", reps: "", done: false });
export const nextSetType = (t?: LiftSet["type"]): LiftSet["type"] | undefined => !t || t === "normal" ? "warmup" : t === "warmup" ? "drop" : t === "drop" ? "failure" : undefined;
/** Strong/Hevy style labels: warm-up, drop and failure sets show W, D or F and take no number. Working sets count 1, 2, 3. */
export const setLabels = (sets: { type?: LiftSet["type"] }[]): string[] => { let n = 0; return sets.map(s => setTypeTag(s.type) || String(++n)); };
/** The previous session's set that lines up with set i: same kind (W/D/F or working) and same position within that kind. */
export function matchPrior<T extends { type?: LiftSet["type"] }>(current: { type?: LiftSet["type"] }[], i: number, prior?: T[]): T | undefined {
  if (!prior) return undefined; const kind = (t?: LiftSet["type"]) => t && t !== "normal" ? t : "normal";
  const k = kind(current[i].type); const nth = current.slice(0, i).filter(v => kind(v.type) === k).length;
  return prior.filter(v => kind(v.type) === k)[nth];
}
export const setTypeTag = (t?: LiftSet["type"]) => t === "warmup" ? "W" : t === "drop" ? "D" : t === "failure" ? "F" : "";
export const isLoggedSet = (s: LiftSet) => s.weight.trim() !== "" && /^\d+(\.\d*)?$|^\.\d+$/.test(s.weight) && Number(s.weight) >= 0 && Number(s.weight) <= 2000 && /^\d+$/.test(s.reps) && Number(s.reps) >= 1 && Number(s.reps) <= 86400;
export const logEnteredSets = (w: Workout): Workout => ({ ...w, exercises: w.exercises.map(e => ({ ...e, sets: e.sets.map(s => ({ ...s, done: isLoggedSet(s) })) })) });
export const exerciseNames = ["Dead hang", "Plank", "Bench press (barbell)", "Incline bench press (dumbbell)", "Chest press (machine)", "Cable fly", "Push-up", "Lat pulldown", "Seated cable row", "Bent-over row (barbell)", "One-arm row (dumbbell)", "Pull-up", "Shoulder press (dumbbell)", "Shoulder press (machine)", "Lateral raise (dumbbell)", "Lateral raise (cable)", "Reverse fly", "Face pull", "Biceps curl (dumbbell)", "Incline curl (dumbbell)", "Hammer curl", "Preacher curl", "Triceps pushdown", "Overhead triceps extension", "Squat (barbell)", "Leg press", "Romanian deadlift", "Deadlift (barbell)", "Leg extension", "Seated leg curl", "Lying leg curl", "Bulgarian split squat", "Hip thrust", "Standing calf raise", "Seated calf raise", "Cable crunch"];
export const completedSets = (w: Workout) => w.exercises.flatMap(e => e.sets.filter(s => w.completedAt ? s.done : isLoggedSet(s)));
/** Only weight x reps exercises add to volume. Bodyweight and timed sets store weight "0" and count as sets only. */
export const volume = (w: Workout) => w.exercises.filter(e => !e.kind).flatMap(e => e.sets.filter(s => (w.completedAt ? s.done : isLoggedSet(s)) && s.type !== "warmup")).reduce((n, s) => n + Number(s.weight) * Number(s.reps), 0);
export type ExerciseKind = "weight" | "bodyweight" | "time" | "weight_time";
export const KIND_LABEL: Record<ExerciseKind, string> = { weight: "Weight × reps", bodyweight: "Bodyweight reps", time: "Time (seconds)", weight_time: "Weight × time" };
/** Stored on an exercise only when it is not weight x reps, so older data is unchanged. */
export const kindOf = (e: { kind?: "bodyweight" | "time" | "weight_time" }): ExerciseKind => e.kind ?? "weight";
export const inferKind = (name: string): ExerciseKind => /\b(farmer'?s?[\s-]*(carry|walk)|carries|suitcase[\s-]*carry|yoke[\s-]*walk|sled[\s-]*(push|pull|drag))\b/i.test(name) ? "weight_time" : /\b(dead[\s-]*hang|plank|wall[\s-]*sit|hollow[\s-]*hold|l[\s-]*sit)\b/i.test(name) ? "time" : "weight";
export const fmtDuration = (sec: number) => sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : `${sec} s`;
export const fmtSet = (kind: ExerciseKind, s: { weight: string; reps: string }) => kind === "time" ? fmtDuration(Number(s.reps) || 0) : kind === "weight_time" ? `${s.weight} kg × ${fmtDuration(Number(s.reps) || 0)}` : kind === "bodyweight" ? `${s.reps} reps` : `${s.weight} kg × ${s.reps}`;
export const WORKOUT_TEMPLATES = Object.freeze([
  Object.freeze({ id: "chest-side-delts-biceps", name: "Chest / Side Delts / Biceps" }),
  Object.freeze({ id: "legs", name: "Legs" }),
  Object.freeze({ id: "back-rear-side-delts-triceps", name: "Back / Rear & Side Delts / Triceps" }),
  Object.freeze({ id: "arms-forearms-a-heavy", name: "Arms & Forearms A (Heavy)" }),
  Object.freeze({ id: "arms-forearms-b-pump", name: "Arms & Forearms B (Pump)" }),
  Object.freeze({ id: "arms-forearms-c-mix", name: "Arms & Forearms C (Mix)" }),
] as const);
/** First-use exercise lists for routines never logged yet. After that, the latest session wins. */
export const ROUTINE_STARTERS: Record<string, { name: string; sets: number }[]> = {
  "arms-forearms-a-heavy": [{name:"Barbell curl",sets:3},{name:"Close-grip bench press",sets:3},{name:"Hammer curl",sets:3},{name:"Reverse curl",sets:3},{name:"Farmer's carry",sets:3}],
  "arms-forearms-b-pump": [{name:"Incline curl (dumbbell)",sets:3},{name:"Overhead triceps extension",sets:3},{name:"Wrist curl",sets:3},{name:"Wrist extension",sets:3},{name:"Dead hang",sets:3}],
  "arms-forearms-c-mix": [{name:"Hammer curl",sets:3},{name:"Reverse curl",sets:3},{name:"Triceps pushdown (rope)",sets:3},{name:"Wrist curl",sets:2},{name:"Farmer's carry",sets:2}],
};
export type TemplateId = typeof WORKOUT_TEMPLATES[number]["id"];
export function freshWorkout(time: number, templateId?: TemplateId): Workout {
  const template = WORKOUT_TEMPLATES.find(t => t.id === templateId);
  if (templateId && !template) throw new Error("Unknown workout template.");
  return { id: crypto.randomUUID(), name: template?.name ?? "Workout", startedAt: new Date(time).toISOString(),
    completedAt: null, revision: 0, timer: { elapsedMs: 0, runningSince: null, lastActivityAt: null }, exercises: [] };
}
export const usesCableSetup = (name: string) => /\b(cables?|pulley|push[ -]?down|face[ -]?pull|pulldown)\b/i.test(name);
export const setupKey = (s?: string) => s?.trim().replace(/\s+/g, " ").toLowerCase() || "";
export const setupIdentity = (setup?: string, machineId?: string) => machineId ? "@machine:" + machineId : setupKey(setup).replace(/^@/, "@@");
const queryIdentity = (s?: string) => s?.startsWith("@") ? s : setupKey(s);
export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export function hasSetupGroups(history: Workout[], name: string) {
  return usesCableSetup(name) || history.some(w => !!w.completedAt && w.exercises.some(e => sameName(e.name, name) && !!e.setup));
}
export function setupGroups(history: Workout[], name: string) {
  const groups = new Map<string, string>();
  for (const w of history) if (w.completedAt) for (const e of w.exercises) {
    if (e.name === name && e.sets.some(s => s.done)) { const id = setupIdentity(e.setup, e.machineId); if (!groups.has(id)) groups.set(id, e.setup ?? "Untagged baseline"); };
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}
export function previousExercise(history: Workout[], name: string, setup?: string, machineId?: string): Exercise | undefined {
  const named = setupIdentity(setup, machineId);
  if (hasSetupGroups(history, name) && !named) return undefined;
  return history.filter(w => !!w.completedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).flatMap(w => [...w.exercises].reverse())
    .find(e => sameName(e.name, name) && setupIdentity(e.setup, e.machineId) === named && e.sets.some(s => s.done));
}
/** Read-only references for the active exercise card. Do not infer tags or substitute another setup. */
export function setReferences(history: Workout[], draftId: string, current: Exercise, mode: "best" | "last") {
  const setup = setupIdentity(current.setup, current.machineId);
  const kind = kindOf(current);
  const logged = (s: LiftSet) => s.done && isLoggedSet(s);
  const sameType = (a: LiftSet, b: LiftSet) => (a.type ?? "normal") === (b.type ?? "normal");
  const candidates = history.filter(w => w.completedAt && w.id !== draftId)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .flatMap(w => [...w.exercises].reverse())
    .filter(e => (current.catalogId && e.catalogId ? current.catalogId === e.catalogId : sameName(e.name, current.name)) &&
      kindOf(e) === kind && setupIdentity(e.setup, e.machineId) === setup && e.grip === current.grip && e.sets.some(logged));
  const compare = (a: LiftSet, b: LiftSet) => (kind === "weight" || kind === "weight_time" ? Number(a.weight) - Number(b.weight) : 0) || Number(a.reps) - Number(b.reps);
  const pick = (sets: (LiftSet | undefined)[]) => sets.reduce<LiftSet | undefined>((best, s) => s && logged(s) && (!best || compare(s, best) > 0) ? s : best, undefined);
  const all = candidates.flatMap(e => e.sets);
  const rows = current.sets.map((s, i) => {
    if (mode === "last") {
      const previous = matchPrior(current.sets, i, candidates[0]?.sets);
      return previous && logged(previous) ? previous : undefined;
    }
    if (s.type === "warmup") return undefined;
    if (kind === "weight" && /^\d+$/.test(s.reps) && Number(s.reps) > 0)
      return pick(all.filter(p => sameType(p, s) && Number(p.reps) === Number(s.reps)));
    if (kind === "weight_time" && s.weight.trim() && Number.isFinite(Number(s.weight)))
      return pick(all.filter(p => sameType(p, s) && Number(p.weight) === Number(s.weight)));
    return pick(candidates.map(e => matchPrior(current.sets, i, e.sets)));
  });
  const overall = mode === "best" && (kind === "time" || kind === "bodyweight") ? pick(all.filter(s => (s.type ?? "normal") === "normal")) : undefined;
  return { rows, overall };
}
/** Blank setup selects the explicit untagged historical series, never all setups. */
export function progressPoints(history: Workout[], name: string, setup?: string) {
  const group = queryIdentity(setup);
  return history.filter(w => !!w.completedAt).sort((a, b) => a.startedAt.localeCompare(b.startedAt)).flatMap(w => {
    const sets = w.exercises.filter(e => e.name === name && setupIdentity(e.setup, e.machineId) === group).flatMap(e => e.sets.filter(s => s.done && s.type !== "warmup"));
    if (!sets.length) return [];
    const best = [...sets].sort((a, b) => Number(b.weight) - Number(a.weight) || Number(b.reps) - Number(a.reps))[0];
    return [{ id: w.id, date: w.startedAt, weight: Number(best.weight), reps: Number(best.reps), sets: sets.length }];
  });
}

// No background writes are needed: derive expiry from persisted user activity.
export const SESSION_IDLE_MS = 90 * 60_000;
export const SESSION_REVIEW_MS = 6 * 60 * 60_000;
export function sessionClock(w: Workout, now: number) {
  const start = Date.parse(w.startedAt);
  const legacyStale = !w.timer && !w.completedAt && now - start >= SESSION_REVIEW_MS;
  const timer = w.timer ?? { elapsedMs: legacyStale ? null : 0, runningSince: w.startedAt, lastActivityAt: w.startedAt };
  const since = timer.runningSince ? Date.parse(timer.runningSince) : null;
  const last = timer.lastActivityAt ? Date.parse(timer.lastActivityAt) : since;
  const needsReview = !w.completedAt && (legacyStale || (since === null && now - start >= SESSION_IDLE_MS) || (since !== null && last !== null &&
    (now - last >= SESSION_IDLE_MS || now - since >= SESSION_REVIEW_MS)));
  // Legacy records have no activity timestamp. Do not invent their duration.
  const unknown = legacyStale || (!w.timer && needsReview);
  const end = w.completedAt ? Date.parse(w.completedAt) : needsReview ? (last ?? start) : now;
  const elapsedMs = unknown || timer.elapsedMs === null ? null : timer.elapsedMs + (since === null ? 0 : Math.max(0, end - since));
  return { elapsedMs, needsReview, running: !w.completedAt && !needsReview && since !== null };
}
export function resumeSession(w: Workout, now: number): Workout {
  const elapsedMs = sessionClock(w, now).elapsedMs;
  const stamp = new Date(now).toISOString();
  return { ...w, timer: { elapsedMs, runningSince: stamp, lastActivityAt: stamp } };
}
export function stopSessionTimer(w: Workout, now: number): Workout {
  return { ...w, timer: { elapsedMs: sessionClock(w, now).elapsedMs, runningSince: null, lastActivityAt: w.timer?.lastActivityAt ?? null } };
}

export const workoutPayload = (w: Workout): Workout => ({ ...w, name: w.name.trim() || "Workout", exercises: w.exercises.map(e => ({ ...e, name: e.name.trim(), sets: e.sets.map(s => ({ ...s, weight: s.weight === "." ? "" : s.weight })) })) });
// Schema parsing makes property order canonical, including optional timer metadata.
export const sameWorkoutPayload = (a: Workout, b: Workout) => JSON.stringify(workoutSchema.parse({ ...workoutPayload(a), revision: 0 })) === JSON.stringify(workoutSchema.parse({ ...workoutPayload(b), revision: 0 }));
