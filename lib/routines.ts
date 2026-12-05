import { WORKOUT_TEMPLATES } from "@/lib/workouts";
export type RoutineExercise = { name: string };
export type Routine = { id: string; name: string; exercises: RoutineExercise[]; builtin: boolean; edited: boolean };
type Saved = { id: string; name: string; exercises: RoutineExercise[] };
const KEY = "stackd.routines.v1";
export function loadSaved(): Saved[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((r): r is Saved => r && typeof r.id === "string" && typeof r.name === "string" && Array.isArray(r.exercises))
      .map(r => ({ id: r.id, name: r.name.slice(0, 80), exercises: r.exercises.filter((e: RoutineExercise) => e && typeof e.name === "string" && e.name.trim()).map((e: RoutineExercise) => ({ name: e.name.trim().slice(0, 80) })).slice(0, 30) }));
  } catch { return []; }
}
export function persist(saved: Saved[]) { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* optional storage */ } }
/** Built-in routines first (edited copy wins), then custom routines. */
export function mergeRoutines(saved: Saved[]): Routine[] {
  const builtins: Routine[] = WORKOUT_TEMPLATES.map(t => { const s = saved.find(x => x.id === t.id); return { id: t.id, name: t.name, exercises: s?.exercises ?? [], builtin: true, edited: !!s }; });
  const custom: Routine[] = saved.filter(s => !WORKOUT_TEMPLATES.some(t => t.id === s.id)).map(s => ({ id: s.id, name: s.name, exercises: s.exercises, builtin: false, edited: true }));
  return [...builtins, ...custom];
}
