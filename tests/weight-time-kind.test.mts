import test from "node:test";
import assert from "node:assert/strict";
import { newWorkoutSet, isLoggedSet, fmtSet, inferKind, volume, workoutSchema, kindOf, KIND_LABEL } from "../lib/workouts.ts";

test("weight_time kind exists with a label and passes schema", () => {
  assert.equal(KIND_LABEL["weight_time"], "Weight × time");
  const w = { id: crypto.randomUUID(), name: "W", startedAt: "2026-12-07T00:00:00Z", completedAt: null, revision: 0,
    exercises: [{ id: crypto.randomUUID(), name: "Farmer's carry", kind: "weight_time", sets: [{ ...newWorkoutSet(), weight: "20", reps: "40" }] }] };
  const parsed = workoutSchema.safeParse(w);
  assert.equal(parsed.success, true);
  assert.equal(kindOf(w.exercises[0]), "weight_time");
});

test("weight_time sets log with kg and seconds", () => {
  assert.equal(isLoggedSet({ ...newWorkoutSet(), weight: "20", reps: "40" }), true);
  assert.equal(isLoggedSet({ ...newWorkoutSet(), weight: "", reps: "40" }), false);
  assert.equal(fmtSet("weight_time", { weight: "20", reps: "40" }), "20 kg × 40 s");
  assert.equal(fmtSet("weight_time", { weight: "24", reps: "75" }), "24 kg × 1:15");
});

test("weight_time sets do not add to kg volume", () => {
  const wt = { id: crypto.randomUUID(), name: "Farmer's carry", kind: "weight_time" as const, sets: [{ ...newWorkoutSet(), weight: "100", reps: "60", done: true }] };
  const w = { id: crypto.randomUUID(), name: "W", startedAt: "2026-12-07T00:00:00Z", completedAt: null, revision: 0,
    exercises: [{ id: crypto.randomUUID(), name: "Curl", sets: [{ ...newWorkoutSet(), weight: "10", reps: "10" }] }, wt] };
  assert.equal(volume(w), 100);
});

test("inferKind spots loaded carries as weight_time, timed holds stay time", () => {
  assert.equal(inferKind("Farmer's carry"), "weight_time");
  assert.equal(inferKind("Farmer carry"), "weight_time");
  assert.equal(inferKind("Suitcase carry"), "weight_time");
  assert.equal(inferKind("Dead hang"), "time");
  assert.equal(inferKind("Bicep curl"), "weight");
});
