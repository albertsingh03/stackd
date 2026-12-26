import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setReferences, type Workout, type Exercise, type LiftSet } from '../lib/workouts.ts';
const set = (weight = 0, reps = 0, type?: LiftSet['type'], done = reps > 0): LiftSet => ({ id: crypto.randomUUID(), weight: reps ? String(weight) : '', reps: reps ? String(reps) : '', done, type });
const exercise = (sets: LiftSet[], kind?: Exercise['kind'], options?: Partial<Exercise>): Exercise => ({ id: crypto.randomUUID(), name: 'Exercise', catalogId: 'exercise', kind, sets, ...options });
const workout = (day: number, ex: Exercise, done = true, id = String(day)): Workout => ({ id, name: 'Fixture', revision: 1, startedAt: `2026-12-${String(day).padStart(2,'0')}T06:00:00Z`, completedAt: done ? `2026-12-${String(day).padStart(2,'0')}T07:00:00Z` : null, exercises: [ex] });
const ref = (history: Workout[], current: Exercise, mode: 'best' | 'last' = 'best') => setReferences(history, 'active', current, mode);
const byReps = (r: ReturnType<typeof ref>) => r.rows.map(s => s?.reps);
test('time: longest by working set, plus overall; last never backfills and ignores active workout', () => {
  const target = exercise([set(),set(),set(),set(0,0,'warmup')], 'time');
  const history = [workout(2, exercise([set(0,70),set(0,18),set(0,36)],'time')), workout(6,exercise([set(0,37),set(0,49),set(0,90,'warmup')],'time')), workout(7,exercise([set(0,99)],'time'),false),workout(8,exercise([set(0,101)],'time'),true,'active')];
  assert.deepEqual(byReps(ref(history,target)), ['70','49','36',undefined]);
  assert.equal(ref(history,target).overall?.reps,'70');
  assert.deepEqual(byReps(ref(history,target,'last')), ['37','49',undefined,'90']);
});
test('weighted reps: best exact entered reps across positions, blank uses same position, never uses warmups or drop sets', () => {
  const history = [workout(1, exercise([set(60,10),set(65,10),set(100,10,'drop'),set(110,10,'warmup'),set(40,10)])),workout(2,exercise([set(70,8),set(75,8)]))];
  assert.deepEqual(ref(history,exercise([set(0,10),set(0,7),set(),set(0,10,'drop')])).rows.map(s => s?.weight), ['65',undefined,'40','100']);
});
test('weighted time: longest at entered weight; blank uses heaviest from same position, preserves seconds', () => {
  const history = [workout(1,exercise([set(15,65),set(20,50)],'weight_time')),workout(2,exercise([set(30,25),set(20,37)],'weight_time'))];
  const rows = ref(history,exercise([set(20,1),set(),set(25,1)],'weight_time')).rows;
  assert.deepEqual(rows.map(s => s && [s.weight,s.reps]), [['20','50'],['20','50'],undefined]);
});
test('bodyweight: reps only, do not mix sets by logging kind, machine, grip, or catalog ID and do not renumber incomplete historical rows', () => {
  const target = exercise([set(),set()], 'bodyweight', {grip:'neutral',setup:'A',machineId:'a'});
  const make = (sets: LiftSet[], options?: Partial<Exercise>) => exercise(sets,'bodyweight',{grip:'neutral',setup:'A',machineId:'a',...options});
  const history = [workout(1,make([set(0,0),set(0,8)])),workout(6,make([set(0,99)],{machineId:'b'})),workout(7,make([set(0,99)],{grip:undefined})),workout(8,make([set(0,99)],{catalogId:'other'})),workout(9,make([set(0,99)],{kind:'time'}))];
  assert.deepEqual(byReps(ref(history,target)),[undefined,'8']);
  assert.deepEqual(byReps(ref(history,target,'last')),[undefined,'8']);
});
