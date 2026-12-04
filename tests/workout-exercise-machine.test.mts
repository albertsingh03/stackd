import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, workout } from './support/workouts-server.mjs';
import { exerciseKey } from '../lib/exercise-catalog.ts';

test('actual workout route binds newly selected machine to exact approved catalogue family and leaves legacy rows unchanged', async () => {
  const server = createServer();
  try {
    server.sql.prepare('INSERT INTO exercise_catalog VALUES (?,?,?)').run('actual-catalogue-id','Custom Shoulder Press',exerciseKey('Custom Shoulder Press'));
    const legacy = workout('Preserved legacy', 2, true);
    server.seed(legacy); const before = server.row(legacy.id);
    const untagged = workout('Synthetic fresh', 0);
    const ex = { id: crypto.randomUUID(), catalogId: 'actual-catalogue-id', name: 'Custom Shoulder Press', machineId: crypto.randomUUID(), setup: 'Synthetic gym / 01', sets: [] };
    const save = (v: unknown) => server.request('/api/workouts', { method: 'PUT', body: JSON.stringify(v) });
    const fresh = { ...untagged, exercises: [ex] };
    assert.equal((await save({ ...fresh, exercises: [{ ...ex, catalogId: 'wrong' }] })).status, 400);
    assert.equal(server.row(fresh.id), null);
    assert.equal((await save(fresh)).status, 200);
    const response = await (await server.request()).json();
    const row = response.workouts.find((w: { id: string }) => w.id === fresh.id);
    assert.deepEqual(row.exercises, [ex]);
    assert.equal((await save({ ...row, exercises: [{ ...ex, catalogId: undefined }] })).status, 409);
    assert.deepEqual(server.row(legacy.id), before);
  } finally { server.close(); }
});
