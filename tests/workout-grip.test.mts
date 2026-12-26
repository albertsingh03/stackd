import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshWorkout, newWorkoutSet, workoutSchema, workoutPayload, sameWorkoutPayload, gripSchema, type Workout } from '../lib/workouts.ts';

const base = (): Workout => {
  const w = { ...freshWorkout(Date.now()), name: 'Biceps / Back' };
  const id = crypto.randomUUID();
  w.exercises = [{ id, blockId: id, catalogId: 'lat-pulldown', name: 'Lat pulldown', sets: [{ ...newWorkoutSet(), weight: '40', reps: '10', done: true }] }];
  return w;
};

test('older saved exercises are untagged; the new field round-trips without changing exercise identity or sets', () => {
  const w = base();
  const old = workoutSchema.parse(workoutPayload(w));
  assert.equal(old.exercises[0].grip, undefined);
  for (const grip of gripSchema.options) {
    const edited = { ...w, exercises: [{ ...w.exercises[0], grip }] };
    const roundTrip = workoutSchema.parse(JSON.parse(JSON.stringify(workoutPayload(edited))));
    assert.deepEqual(roundTrip.exercises[0], { ...old.exercises[0], grip });
    assert.equal(sameWorkoutPayload(w, edited), false);
  }
  assert.equal(workoutSchema.safeParse({ ...w, exercises: [{ ...w.exercises[0], grip: 'anything' }] }).success, false);
});
