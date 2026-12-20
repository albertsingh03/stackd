import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCoachExercises, muscleTags, normalizedCoachFocus, recommendNextWorkout } from '../lib/next-workout.ts';
import { exerciseKey } from '../lib/exercise-catalog.ts';
import { exerciseNames, workoutSchema, type Exercise, type Workout } from '../lib/workouts.ts';
import type { Routine } from '../lib/routines.ts';
const now = Date.parse('2026-12-20T09:00:00Z');
const DAY = 86400000;
const back = ['Iso lateral row','Lat pulldown','Hammer curl'];
const legs = ['Leg press','Romanian deadlift','Standing calf raise'];
const chest = ['Bench press (barbell)','Cable fly','Triceps pushdown'];
const arms = ['Lateral raise','Triceps pushdown','Wrist curl'];
const makeup = ['Not a real move ABC','Untyped test move','Unmapped trial'];
const catalog = [...new Set([...back,...legs,...chest,...arms,...makeup])].map(name => ({ id: crypto.randomUUID(), name, normalized_key: exerciseKey(name) }));
function exercise(name: string, patch: Partial<Exercise> = {}): Exercise {
  const id = crypto.randomUUID();
  return { id, blockId:id, name, catalogId:catalog.find(x => x.name === name)?.id, sets: [15,20,25].map(x => ({ id: crypto.randomUUID(), weight:String(x), reps:'6', done:true })), ...patch };
}
function session(title: string, days: number, names: string[], finished = true): Workout {
  const time = now - days * DAY;
  return { id: crypto.randomUUID(), name:title, startedAt: new Date(time - 3600000).toISOString(), completedAt: finished ? new Date(time).toISOString() : null, revision:1, exercises:names.map(name => exercise(name)) };
}
const result = (history: Workout[], routines: Routine[] = []) => recommendNextWorkout({ history, routines, catalog, now });

test('built-in movements have reviewed exact tags; unknown custom names are never guessed', () => {
  assert.deepEqual(exerciseNames.filter(name => !muscleTags(name)), []);
  assert.equal(muscleTags('cable fly, unknown variation'),undefined);
  assert.deepEqual(muscleTags('Iso-lateral row')?.primary,['back']);
});

test('a familiar legs layout wins over yesterday’s back, drafts and future logs are ignored; read-only and shorter', () => {
  const history = [session('Back / Biceps',0.15,back), session('Legs',4,legs), session('Chest / Triceps',2,chest), session('Unfinished',0.05,legs,false), session('Future',-3,legs)];
  const unchanged = JSON.stringify(history);
  const r = result(history).recommendation!;
  assert.equal(r.plan.title,'Legs');
  assert.ok(r.focus.includes('quads'));
  assert.match(r.detail,/4 days ago/);
  assert.ok(r.shortPlan.moves.length < r.plan.moves.length);
  assert.ok(r.shortPlan.moves.every(m => m.slots <= 2));
  assert.equal(JSON.stringify(history),unchanged);
});

test('missing, old, and unmapped history is not an inferred rest day; warmups alone do not count', () => {
  assert.equal(result([]).reason,'no-history');
  assert.equal(result([session('Warmup only',1,legs)].map(w => ({...w,exercises:w.exercises.map(e => ({...e,sets:e.sets.map(s => ({...s,type:'warmup'}))}))}))).reason,'no-history');
  assert.equal(result([session('Old',31,back)]).reason,'too-little-mapped');
  assert.equal(result([session('Unknown today',0.25,makeup),session('Back last week',6,back.slice(0,1))]).reason,'too-little-mapped');
});

test('you can rest when suggested work overlaps recent sessions; saved routine choices require current verified exercises', () => {
  const w = session('My upper-pull day',0.10,back);
  assert.equal(result([w]).recommendation?.recent,true);
  const invalid: Routine = {id:'absent', name:'Unavailable', exercises:[{name:'Not a catalog exercise'}], builtin:false, edited:true};
  const valid: Routine = {id:'familiar', name:'My legs plan', exercises:legs.map(name => ({name})), builtin:false, edited:true};
  const r = result([w], [invalid,valid]).recommendation;
  assert.equal(r?.plan.title,valid.name);
  assert.ok(r?.plan.moves.every(m => !!m.catalogId));
});

test('machine split uses one plan move; a started plan has fresh empty sets, no machine data and unchanged old sets', () => {
  const w = session('Machine segments',2,back);
  const first = w.exercises[0];
  w.exercises.splice(1,0,exercise(first.name,{blockId:first.blockId,machineId:crypto.randomUUID(),setup:'Reference machine'}));
  const changes = JSON.stringify(w);
  const recommendation = result([w]).recommendation!;
  assert.equal(recommendation.plan.moves.filter(m => m.name===first.name).length,1);
  const created = buildCoachExercises(recommendation.plan.moves);
  assert.ok(created.every(e => e.blockId === e.id && !e.machineId && !e.setup && e.sets.every(s => !s.done && !s.weight && !s.reps)));
  const draft: Workout = {...w,id:crypto.randomUUID(),revision:0,completedAt:null,exercises:created};
  assert.equal(workoutSchema.safeParse(draft).success,true);
  assert.equal(JSON.stringify(w),changes);
});

test('only catalog still available to the signed-in user can appear in a plan', () => {
  const w = session('Archived unavailable',2,legs);
  const r = recommendNextWorkout({ history:[w], routines:[], catalog:[], now });
  assert.equal(r.recommendation,null);
});


test('focus areas are normalised and prioritise familiar arms and shoulders over balanced coverage', () => {
  assert.deepEqual(normalizedCoachFocus(['shoulders','unknown','arms','arms',null]), ['arms','shoulders']);
  assert.deepEqual(normalizedCoachFocus({ arms:true }), []);
  const history = [session('Legs',5,legs), session('Arms / Shoulders',2,arms)];
  const recommend = (focusAreas: ('arms'|'shoulders')[]) => recommendNextWorkout({ history, routines:[], catalog, now, focusAreas }).recommendation!;
  assert.equal(recommend([]).plan.title,'Legs');
  const focussed = recommend(['arms','shoulders']);
  assert.equal(focussed.plan.title,'Arms / Shoulders');
  assert.equal(focussed.matchesPriority,true);
  assert.ok(focussed.focus.includes('shoulders'));
  assert.ok(focussed.shortPlan.moves.some(m => m.primary.includes('shoulders')));
  assert.equal(recommend([]).plan.title,'Legs');
});

test('focus never invents plans or overrides a recent workout with the same muscle groups', () => {
  const history = [session('Legs',5,legs), session('Arms / Shoulders just logged',0.2,arms)];
  const r = recommendNextWorkout({ history, routines:[], catalog, now, focusAreas:['arms','shoulders'] }).recommendation!;
  assert.equal(r.plan.title,'Legs');
  assert.equal(r.matchesPriority,false);
  const absent = recommendNextWorkout({ history:history.slice(0,1), routines:[], catalog, now, focusAreas:['arms','shoulders'] }).recommendation!;
  assert.equal(absent.plan.title,'Legs');
  assert.equal(absent.matchesPriority,false);
});
