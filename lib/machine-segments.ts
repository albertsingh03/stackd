import { isLoggedSet, newWorkoutSet, type Exercise, type Workout } from "./workouts";
import { machineLabel, type Machine } from "./private-training-reference";

export const hasSetInput = (e: Exercise) => e.sets.some(s => !!(s.weight || s.reps || s.done));
export const hasPartialSet = (e: Exercise) => e.sets.some(s => !!(s.weight || s.reps || s.done) && !isLoggedSet(s));
export const sameFamily = (a: Exercise, b: Exercise) => a.catalogId && b.catalogId ? a.catalogId === b.catalogId : a.name === b.name;
export const sameBlock = (a:Exercise,b:Exercise) => a.blockId || b.blockId ? !!a.blockId && a.blockId===b.blockId : sameFamily(a,b);
export const closedSegment = (draft: Workout, index: number) => draft.exercises.slice(index + 1).some(e => sameBlock(draft.exercises[index], e));
/** Only a confirmed selection (or exact pre-default history with finished sets) is a source. */
function recentConfirmed(exercises: Exercise[], catalogId: string, allowUnlogged: boolean) {
  const candidates = [...exercises].reverse().filter(e => e.catalogId===catalogId && e.machineId && !e.machineDefault &&
    (allowUnlogged || e.sets.some(s=>s.done)));
  // Explicit timestamps account for changing an earlier block after a later one.
  const timestamped = candidates.filter(e=>e.machineSelectedAt!==undefined).sort((a,b)=>b.machineSelectedAt!-a.machineSelectedAt!);
  return timestamped[0] ?? candidates[0];
}
export function lastConfirmedMachine(history: Workout[], exercise: Pick<Exercise,"catalogId">, profiles: Machine[], current?: Workout): Machine | undefined {
  if(!exercise.catalogId) return;
  const local=current&&recentConfirmed(current.exercises,exercise.catalogId,true);
  const historical=[...history].filter(w=>w.completedAt).sort((a,b)=>b.startedAt.localeCompare(a.startedAt))
    .map(w=>recentConfirmed(w.exercises,exercise.catalogId!,false)).find(Boolean);
  return profiles.find(m=>m.id===(local??historical)?.machineId);
}
export function selectMachineForFuture(w: Workout, exerciseId: string, machine?: Machine, chosenAt?: number) {
  const i = w.exercises.findIndex(e => e.id === exerciseId);
  if (i < 0 || w.completedAt || closedSegment(w,i)) return { error: "This setup is no longer open for changes." } as const;
  const current = w.exercises[i];
  if(!machine && !current.machineId && !current.setup) return {workout:w} as const;
  if(current.machineId && current.machineId===machine?.id) {
    if(!current.blockId) return {workout:w} as const;
    const confirmed:Exercise={...current,machineDefault:undefined,machineSelectedAt:chosenAt};
    return {workout:{...w,exercises:w.exercises.map(e=>e.id===exerciseId?confirmed:e)}} as const;
  }
  if (hasPartialSet(current)) return { error: "Finish or clear the partial set before switching machines." } as const;
  const context = machine ? {machineId:machine.id,setup:machineLabel(machine),machineDefault:undefined,machineSelectedAt:current.blockId?chosenAt:undefined}
    : {machineId:undefined,setup:undefined,machineDefault:undefined,machineSelectedAt:undefined};
  if (!hasSetInput(current)) return { workout:{...w, exercises:w.exercises.map(e => e.id === exerciseId ? {...e,...context} : e)} } as const;
  if (w.exercises.length >= 30) return { error:"This workout has reached its setup capacity. Finish it before switching." } as const;
  const next: Exercise = {...current,...context,id:crypto.randomUUID(),sets:[newWorkoutSet(),newWorkoutSet(),newWorkoutSet()]};
  const exercises = [...w.exercises];
  exercises.splice(i+1,0,next);
  return { workout:{...w,exercises} } as const;
}
