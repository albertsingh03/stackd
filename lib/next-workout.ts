import { exerciseKey, type CatalogExercise } from "./exercise-catalog";
import type { Routine } from "./routines";
import { inferKind, isLoggedSet, newWorkoutSet, type Exercise, type ExerciseKind, type Workout } from "./workouts";

export type Muscle = "chest" | "back" | "shoulders" | "biceps" | "triceps" | "forearms" | "quads" | "hamstrings" | "glutes" | "calves" | "core";
export const coachFocusAreas = {
  arms: ["biceps", "triceps", "forearms"], shoulders: ["shoulders"], chest: ["chest"],
  back: ["back"], legs: ["quads", "hamstrings", "glutes", "calves"], core: ["core"],
} as const satisfies Record<string, readonly Muscle[]>;
export type CoachFocus = keyof typeof coachFocusAreas;
export const coachFocusOptions = Object.keys(coachFocusAreas) as CoachFocus[];
export const normalizedCoachFocus = (value: unknown): CoachFocus[] => Array.isArray(value) ? coachFocusOptions.filter(area => value.includes(area)) : [];
type Tags = { primary: readonly Muscle[]; secondary: readonly Muscle[] };
// Exact, normalised aliases for familiar movements. No fuzzy guessing or name-based parsing of routines.
const tagMap = new Map<string, Tags>();
function tag(names: readonly string[], primary: readonly Muscle[], secondary: readonly Muscle[] = []) {
  for (const name of names) tagMap.set(exerciseKey(name), { primary, secondary });
}
tag(["Bench press", "Bench press (barbell)", "Bench press (dumbbell)", "Flat dumbbell press", "Incline bench press", "Incline bench press (dumbbell)", "Incline bench press (barbell)", "Incline dumbbell press", "Chest press", "Chest press (machine)", "Machine chest press", "Incline chest press", "Push-up", "Push up"], ["chest"], ["triceps", "shoulders"]);
tag(["Cable fly", "Chest fly", "Pec deck", "Pec fly", "Machine fly", "Dumbbell fly", "Cable crossover"], ["chest"]);
tag(["Shoulder press", "Dumbbell shoulder press", "Machine shoulder press", "Shoulder press (machine)", "Overhead press", "Overhead press (barbell)", "Military press", "Seated dumbbell press", "Shoulder press (dumbbell)"], ["shoulders"], ["triceps"]);
tag(["Lateral raise", "Lateral raise (dumbbell)", "Cable lateral raise", "Lateral raise (cable)", "Machine lateral raise", "Side delt raise", "Dumbbell lateral raise", "Front raise", "Rear delt fly", "Reverse fly", "Reverse pec deck", "Face pull", "Face pull (rope)"], ["shoulders"]);
tag(["Lat pulldown", "Pulldown", "Wide grip lat pulldown", "Lat pulldown (wide grip)", "Neutral grip lat pulldown", "Close grip lat pulldown", "Pull-up", "Chin-up", "Assisted pull-up", "Cable row", "Seated cable row", "Seated row", "Bent-over row", "Bent-over row (barbell)", "Barbell row", "Dumbbell row", "One arm dumbbell row", "One-arm row (dumbbell)", "T-bar row", "Machine row", "Chest supported row", "Iso lateral row", "Iso row", "Iso lateral high row"], ["back"], ["biceps", "forearms"]);
tag(["Straight-arm pulldown", "Dumbbell pullover", "Cable pullover", "Lat pullover"], ["back"]);
tag(["Biceps curl", "Biceps curl (dumbbell)", "Dumbbell curl", "Barbell curl", "EZ bar curl", "EZ-bar curl", "Cable curl", "Biceps cable curl", "Biceps curl (cable)", "Preacher curl", "Preacher curl (machine)", "Incline curl (dumbbell)", "Incline dumbbell curl", "Concentration curl"], ["biceps"]);
tag(["Hammer curl", "Hammer curls", "Dumbbell hammer curl", "Rope hammer curl", "Reverse curl", "Reverse barbell curl"], ["biceps", "forearms"]);
tag(["Triceps pushdown", "Triceps pushdown (rope)", "Triceps pushdown (bar)", "Rope pushdown", "Overhead triceps extension", "Cable overhead triceps extension", "Triceps extension", "Triceps extension (cable)", "Skullcrusher", "Skull crushers", "Triceps kickback"], ["triceps"]);
tag(["Close-grip bench press", "Close grip bench press", "Triceps dip", "Assisted dip", "Dip"], ["triceps"], ["chest", "shoulders"]);
tag(["Wrist curl", "Wrist extension", "Farmer's carry", "Farmers carry", "Farmer walk", "Farmer's walk", "Dead hang"], ["forearms"]);
tag(["Squat", "Back squat", "Barbell squat", "Squat (barbell)", "Front squat", "Goblet squat", "Smith squat", "Hack squat", "Leg press", "Leg press (machine)", "Lunge", "Dumbbell lunge", "Walking lunge", "Bulgarian split squat", "Split squat", "Step-up"], ["quads"], ["glutes"]);
tag(["Leg extension", "Leg extension (machine)", "Leg extensions"], ["quads"]);
tag(["Romanian deadlift", "Romanian deadlift (barbell)", "RDL", "Stiff leg deadlift", "Good morning"], ["hamstrings"], ["glutes", "back"]);
tag(["Deadlift", "Deadlift (barbell)", "Trap bar deadlift", "Sumo deadlift"], ["glutes", "hamstrings"], ["back", "forearms"]);
tag(["Leg curl", "Leg curl (machine)", "Hamstring curl", "Seated leg curl", "Lying leg curl", "Prone leg curl"], ["hamstrings"]);
tag(["Hip thrust", "Hip thrust (barbell)", "Hip thrust (machine)", "Glute bridge", "Glute kickback", "Cable kickback", "Hip abduction"], ["glutes"]);
tag(["Calf raise", "Calf raise (machine)", "Standing calf raise", "Seated calf raise", "Leg press calf raise"], ["calves"]);
tag(["Plank", "Side plank", "Hollow hold", "Crunch", "Cable crunch", "Leg raise", "Hanging leg raise", "Ab wheel rollout", "Abdominal crunch", "Sit-up", "Russian twist"], ["core"]);
export const muscleTags = (name: string): Tags | undefined => tagMap.get(exerciseKey(name));

const DAY = 24 * 60 * 60 * 1000;
const KNOWN_WINDOW = 90 * DAY;
const WORK_WINDOW = 7 * DAY;
const RECENT_WINDOW = 30 * 60 * 60 * 1000;
const workSets = (ex: Exercise) => ex.sets.filter(s => s.done && s.type !== "warmup" && isLoggedSet(s));
const namesKey = (names: string[]) => names.map(exerciseKey).sort().join("|");
const safeKind = (kind: unknown, name: string): ExerciseKind => kind === "weight" || kind === "bodyweight" || kind === "time" || kind === "weight_time" ? kind : inferKind(name);

export type CoachMove = {
  key: string;
  name: string;
  catalogId?: string;
  kind: ExerciseKind;
  slots: number;
  primary: readonly Muscle[];
  secondary: readonly Muscle[];
};
export type CoachPlan = { id: string; title: string; moves: CoachMove[]; source: "history" | "routine" };
export type CoachResult = {
  plan: CoachPlan;
  shortPlan: CoachPlan;
  detail: string;
  recent: boolean;
  focus: Muscle[];
  lastWorkoutAt: number;
  matchesPriority: boolean;
};
export type CoachAvailability = { recommendation: CoachResult | null; reason: "ready" | "no-history" | "too-little-mapped" };

function planMove(name: string, kind: unknown, slots: number, id?: string): CoachMove {
  const key = exerciseKey(name), tags = muscleTags(name);
  return { key, name, kind: safeKind(kind, name), slots: Math.max(1, Math.min(4, Math.round(slots))), primary: tags?.primary ?? [], secondary: tags?.secondary ?? [], ...(id ? { catalogId: id } : {}) };
}
function fromWorkout(w: Workout, catalog: Map<string, CatalogExercise>) {
  // Repeat movements, not earlier/later machine segments or their logged sets. Count each real work set in coverage separately.
  const moves = new Map<string, CoachMove>();
  for (const exercise of w.exercises) {
    const slots = workSets(exercise).length;
    const key = exerciseKey(exercise.name);
    if (!key || !slots) continue;
    const match = catalog.get(key), existing = moves.get(key);
    if (!match) continue; // Never preload an exercise no longer in the current owner catalog.
    const move = planMove(match.name, match.kind ?? exercise.kind, slots + (existing?.slots ?? 0), match.id);
    moves.set(key, existing ? { ...existing, slots: move.slots } : move);
  }
  return [...moves.values()].slice(0, 8);
}
function shorter(plan: CoachPlan, priority: ReadonlySet<Muscle>): CoachPlan {
  const seen = new Set<Muscle>(), picked: CoachMove[] = [];
  const cap = Math.min(3, Math.max(1, plan.moves.length - 1));
  const ordered = [...plan.moves].sort((a, b) => Number(b.primary.some(m => priority.has(m))) - Number(a.primary.some(m => priority.has(m))));
  for (const move of ordered) {
    if (picked.length === cap) break;
    if (!move.primary.some(m => !seen.has(m))) continue;
    picked.push(move); move.primary.forEach(m => seen.add(m));
  }
  for (const move of ordered) {
    if (picked.length === cap) break;
    if (!picked.includes(move) && move.primary.length) picked.push(move);
  }
  return { ...plan, id: `${plan.id}-short`, moves: plan.moves.filter(m => picked.includes(m)).map(m => ({ ...m, slots: Math.min(m.slots, 2) })) };
}

export function recommendNextWorkout({ history, routines, catalog, now, focusAreas = [] }: {
  history: readonly Workout[]; routines: readonly Routine[]; catalog: readonly CatalogExercise[]; now: number; focusAreas?: readonly CoachFocus[];
}): CoachAvailability {
  const priority = new Set<Muscle>(normalizedCoachFocus(focusAreas).flatMap(area => [...coachFocusAreas[area]]));
  const eligible = history.flatMap(w => {
    const ts = Date.parse(w.completedAt ?? "");
    return Number.isFinite(ts) && ts <= now && ts > now - KNOWN_WINDOW && w.exercises.some(e => workSets(e).length) ? [{ w, ts }] : [];
  }).sort((a, b) => b.ts - a.ts || a.w.id.localeCompare(b.w.id));
  if (!eligible.length) return { recommendation: null, reason: "no-history" };
  const latest = eligible[0], knownCatalog = new Map(catalog.map(c => [exerciseKey(c.name), c]));
  const last = new Map<Muscle, number>(), week = new Map<Muscle, number>(), latestExposure = new Set<Muscle>();
  let measured = 0, mapped = 0;
  for (const { w, ts } of eligible) for (const exercise of w.exercises) {
    const count = workSets(exercise).length;
    if (!count) continue;
    const tags = muscleTags(exercise.name);
    if (ts > now - 28 * DAY) { measured += count; if (tags) mapped += count; }
    if (!tags) continue;
    tags.primary.forEach(m => {
      if (!last.has(m)) last.set(m, ts);
      if (ts > now - WORK_WINDOW) week.set(m, (week.get(m) ?? 0) + count / tags.primary.length);
    });
    if (w.id === latest.w.id) [...tags.primary, ...tags.secondary].forEach(m => latestExposure.add(m));
  }
  // Unknown lifts do not count as rest. Avoid prescriptive advice when recent coverage is mostly unknown.
  if (measured < 3 || mapped / measured < 0.6) return { recommendation: null, reason: "too-little-mapped" };
  const candidates = new Map<string, CoachPlan>();
  function add(plan: CoachPlan) {
    if (!plan.moves.length || plan.moves.filter(m => m.primary.length).length / plan.moves.length < 0.6) return;
    const key = namesKey(plan.moves.map(m => m.name));
    if (!candidates.has(key)) candidates.set(key, plan);
  }
  for (const routine of routines) {
    if (!routine.edited || !routine.exercises.length || !routine.exercises.every(e => knownCatalog.has(exerciseKey(e.name)))) continue;
    const moves = new Map<string, CoachMove>();
    for (const e of routine.exercises) {
      const match = knownCatalog.get(exerciseKey(e.name))!;
      const move = planMove(match.name, match.kind, 3, match.id);
      if (move.key) moves.set(move.key, move);
    }
    add({ id: `routine-${routine.id}`, title: routine.name, moves: [...moves.values()].slice(0, 8), source: "routine" });
  }
  for (const { w } of eligible) add({ id: `history-${w.id}`, title: w.name, moves: fromWorkout(w, knownCatalog), source: "history" });
  const recentSession = now - latest.ts < RECENT_WINDOW;
  const need = (m: Muscle) => {
    const touched = last.get(m), recent = touched !== undefined && now - touched < RECENT_WINDOW;
    // Coverage is a rough ranking heuristic, never a readiness score or prescription.
    return (touched === undefined ? 2 : Math.min(2.6, (now - touched) / (3 * DAY))) + 1.3 / (1 + (week.get(m) ?? 0)) - (recent ? 4 : 0);
  };
  const ranked = [...candidates.values()].flatMap(plan => {
    const primary = [...new Set(plan.moves.flatMap(move => move.primary))];
    const secondary = [...new Set(plan.moves.flatMap(move => move.secondary))].filter(m => !primary.includes(m));
    if (!primary.length) return [];
    const overlap = primary.filter(m => latestExposure.has(m)).length / primary.length;
    const indirectPenalty = secondary.some(m => latestExposure.has(m)) && recentSession ? 0.45 : 0;
    const score = primary.reduce((acc,m) => acc + need(m), 0) / primary.length - (recentSession ? overlap * 1.85 : 0) - indirectPenalty;
    const priorityHits = primary.filter(m => priority.has(m));
    const eligibleHits = priorityHits.filter(m => !(recentSession && latestExposure.has(m)) && !(last.has(m) && now - last.get(m)! < RECENT_WINDOW));
    // Bias, not an override: a busy recent muscle earns no bonus, and indirect work alone isn't a match.
    const boost = eligibleHits.length ? 3 * eligibleHits.length / primary.length + 1.5 * Math.min(2, eligibleHits.length) : 0;
    return [{ plan, primary, overlap, score, rank: score + boost, matchesPriority: priorityHits.length > 0 }];
  }).sort((a,b) => b.rank - a.rank || a.plan.title.localeCompare(b.plan.title) || a.plan.id.localeCompare(b.plan.id));
  const top = ranked[0];
  if (!top) return { recommendation: null, reason: "too-little-mapped" };
  const focus = [...top.primary].sort((a,b) => Number(priority.has(b)) - Number(priority.has(a)) || need(b) - need(a)).slice(0, 3);
  const daysSince = (m: Muscle) => last.has(m) ? Math.floor((now - last.get(m)!) / DAY) : null;
  const days = daysSince(focus[0]);
  const coverage = focus.every(m => daysSince(m) === days) ? focus : focus.slice(0, 1);
  const label = coverage.length > 1 ? `${coverage.slice(0, -1).join(", ")} and ${coverage.at(-1)}` : coverage[0];
  const detail = days === null ? `No recent mapped work sets for ${label}.` : days === 0 ? `Last logged work for ${label}: within the past day.` : `Last logged work for ${label}: ${days === 1 ? "1 day" : `${days} days`} ago.`;
  return { reason: "ready", recommendation: { plan: top.plan, shortPlan: shorter(top.plan, priority), detail, recent: recentSession && (top.overlap > 0.35 || top.score < 0), focus, lastWorkoutAt: latest.ts, matchesPriority: top.matchesPriority } };
}

/** Start creates a new layout only. Never carry across weights, reps, set status or a previous machine assignment. */
export function buildCoachExercises(moves: readonly CoachMove[], uuid: () => string = () => crypto.randomUUID()): Exercise[] {
  return moves.slice(0, 8).map(move => {
    const id = uuid();
    return { id, blockId: id, name: move.name, ...(move.catalogId ? { catalogId: move.catalogId } : {}), ...(move.kind !== "weight" ? { kind: move.kind } : {}),
      sets: Array.from({ length: Math.max(1, Math.min(4, Number.isFinite(move.slots) ? Math.round(move.slots) : 1)) }, () => newWorkoutSet()) };
  });
}
