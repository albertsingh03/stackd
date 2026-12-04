import test from "node:test";
import assert from "node:assert/strict";
import { compressPhoto, exportReference, readMachines, readNote, readPhoto, saveMachine, saveNote, savePhoto } from "../lib/private-training-reference.ts";
import { freshWorkout, previousExercise, setupIdentity, progressPoints, workoutSchema } from "../lib/workouts.ts";
import { createServer, workout } from "./support/workouts-server.mjs";
import { exerciseKey } from "../lib/exercise-catalog.ts";

const image = (bytes: string) => ({ thumb: "data:image/jpeg;base64," + bytes, full: "data:image/jpeg;base64," + bytes });
function store() {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); }
  };
}
test("notes are reusable only under exact catalogue ID; empty note removes only its key", () => {
  const s = store();
  saveNote(s, "exact-1", "  Bench at notch 3.\nNext line. ");
  assert.equal(readNote(s, "exact-1"), "Bench at notch 3.\nNext line.");
  assert.equal(readNote(s, "exact-2"), "");
  saveNote(s, "exact-2", "Different machine."); saveNote(s, "exact-1", "");
  assert.equal(readNote(s, "exact-1"), ""); assert.equal(readNote(s, "exact-2"), "Different machine.");
  assert.throws(() => saveNote(s, "exact-2", "a".repeat(601)));
  assert.equal(readNote(s, "exact-2"), "Different machine.");
});

test("stable IDs independent of name, optional photo replace and deletion do not edit other records or mounted data", () => {
  const s = store();
  const one = saveMachine(s, { gym: "Demo A", name: "Station 1" });
  const other = saveMachine(s, { gym: "Demo B", name: "Station 1" });
  assert.notEqual(one.id, other.id);
  assert.throws(() => saveMachine(s, { gym: "demo a", name: "station 1" }));
  assert.equal(readPhoto(s, one.id), undefined);
  savePhoto(s, one.id, image("/9j/"));
  const renamed = saveMachine(s, { gym: "Demo A", name: "Left stack" }, one.id);
  assert.equal(renamed.id, one.id);
  assert.throws(() => savePhoto(s, one.id, { thumb: "javascript:evil", full: "" }));
  assert.deepEqual(readPhoto(s, one.id), image("/9j/"));
  savePhoto(s, one.id, image("/9j/4A=="));
  assert.deepEqual(readPhoto(s, one.id), image("/9j/4A=="));
  assert.equal(readPhoto(s, other.id), undefined);
  savePhoto(s, one.id, null);
  assert.equal(readPhoto(s, one.id), undefined);
  assert.equal(readMachines(s).find(m => m.id === one.id)?.name, "Left stack");
});

test("versioned backup includes all local metadata and photos, fails closed for missing parent and ignores unrelated exercises/legacy storage", () => {
  const s = store();
  const one = saveMachine(s, { gym: "Demo A", name: "Station 1" });
  saveNote(s, "cable-catalog-id", "seat 2"); savePhoto(s, one.id, image("/9j/"));
  s.setItem("unrelated", "not exported");
  const before = [...Array(s.length)].map((_, i) => [s.key(i), s.getItem(s.key(i)!)]);
  assert.deepEqual(JSON.parse(JSON.stringify(exportReference(s))), {
    version: 1, storage: "preview-browser-local", notes: [{ catalogId: "cable-catalog-id", note: "seat 2" }], machines: [one], photos: [{ machineId: one.id, ...image("/9j/") }]
  });
  assert.deepEqual([...Array(s.length)].map((_, i) => [s.key(i), s.getItem(s.key(i)!)]), before);
  s.removeItem(before.find(([k]) => k?.includes(":machine:"))![0]!);
  assert.throws(() => exportReference(s), /without a machine/);
});

test("photo encoding rejects unsupported or large input before opening a decoder", async () => {
  await assert.rejects(compressPhoto(new File(["demo"], "example.heic", { type: "image/heic" })), /HEIC/);
  await assert.rejects(compressPhoto(new File([new Uint8Array(15_000_001)], "big.jpg", { type: "image/jpeg" })), /15 MB/);
});

test("A stable profile keeps raw loads in one group across rename; legacy equal-looking label, other machine, and untagged history remain separate", () => {
  const id = crypto.randomUUID(), other = crypto.randomUUID();
  function make(weight: string, setup?: string, machineId?: string) {
    const w = workout("Synthetic cable", 1, true);
    return { ...w, id: crypto.randomUUID(), exercises: [{ ...w.exercises[0], name: "Cable fly", setup, machineId, sets: [{ ...w.exercises[0].sets[0], weight }] }] };
  }
  const rows = [make("22.50", "Demo / A", id), make("23.75", "Demo / Left", id), make("40", "Demo / A", other), make("44", "Demo / A"), make("99")];
  const immutable = JSON.stringify(rows);
  assert.equal(previousExercise(rows, "Cable fly", "Demo / Left", id)?.sets[0].weight, "22.50");
  assert.deepEqual(progressPoints(rows, "Cable fly", setupIdentity("Demo / Left", id)).map(x => x.weight), [22.5, 23.75]);
  assert.deepEqual(progressPoints(rows, "Cable fly", "Demo / A").map(x => x.weight), [44]);
  assert.deepEqual(progressPoints(rows, "Cable fly").map(x => x.weight), [99]);
  assert.equal(JSON.stringify(rows), immutable);
  assert.equal(workoutSchema.safeParse(make("25", undefined, id)).success, false);
});

test("the actual workout API/SQLite preserves machine ID, label snapshot and raw set data; leaves older workout untouched", async () => {
  const server = createServer();
  try {
    const previous = workout("Synthetic legacy", 1, true);
    server.seed(previous);
    const old = server.row(previous.id);
    server.sql.prepare("INSERT INTO exercise_catalog VALUES (?,?,?)").run("test-id","Cable fly",exerciseKey("Cable fly"));
    const fresh = freshWorkout(Date.parse("2026-11-12T10:00:00.000Z"), "legs");
    assert.equal((await server.request("/api/workouts", { method: "PUT", body: JSON.stringify(fresh) })).status, 200);
    const exercise = { ...previous.exercises[0], name: "Cable fly", machineId: crypto.randomUUID(), setup: "Demo gym / Demo station", sets: [{ ...previous.exercises[0].sets[0], weight: "22.50" }] };
    const finished = { ...fresh, revision: 1, completedAt: "2026-11-12T10:01:00.000Z", exercises: [exercise] };
    assert.equal((await server.request("/api/workouts", { method: "PUT", body: JSON.stringify(finished) })).status, 200);
    const data = await (await server.request()).json();
    const current = data.workouts.find((w: { id: string }) => w.id === fresh.id);
    assert.equal(current.exercises[0].machineId, exercise.machineId);
    assert.equal(current.exercises[0].setup, exercise.setup);
    assert.equal(current.exercises[0].sets[0].weight, "22.50");
    assert.deepEqual(server.row(previous.id), old);
  } finally { server.close(); }
});

test('thumbnail projection uses no full photo read when cached, refreshes on replace/remove, and preserves legacy export format',async()=>{
  const {readPhotoThumbnail}=await import('../lib/private-training-reference.ts');
  const reads:string[]=[];
  const s=store();
  const observed={...s,get length(){return s.length;},getItem:(key:string)=>{reads.push(key);return s.getItem(key);}};
  const m=saveMachine(observed,{gym:"Sample",name:"Bench"});
  const original={thumb:"data:image/jpeg;base64,/9j/",full:"data:image/jpeg;base64,/9j/4A=="};
  const newer={thumb:"data:image/jpeg;base64,/9j/ww==",full:"data:image/jpeg;base64,/9j/8A=="};
  savePhoto(observed,m.id,original);
  reads.length=0;
  assert.equal(readPhotoThumbnail(observed,m.id),original.thumb);
  assert.ok(reads.length===1&&reads[0].endsWith("photo-thumb:"+m.id));
  assert.deepEqual(exportReference(observed).photos,[{machineId:m.id,...original}]);
  savePhoto(observed,m.id,newer);
  assert.equal(readPhotoThumbnail(observed,m.id),newer.thumb);
  const sidecar=reads.find(k=>k.endsWith("photo-thumb:"+m.id))!;
  observed.removeItem(sidecar);
  assert.equal(readPhotoThumbnail(observed,m.id),newer.thumb);
  assert.deepEqual(readPhoto(observed,m.id),newer);
  savePhoto(observed,m.id,null);
  assert.equal(readPhotoThumbnail(observed,m.id),undefined);
  assert.equal(readPhoto(observed,m.id),undefined);
});
