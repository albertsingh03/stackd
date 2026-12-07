import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer, workout, deletePath, ownerOf } from './support/workouts-server.mjs';

// Real route handlers + real migrations (0000-0005) on in-memory SQLite. Every request is a separate signed-in user.
const A = 'user-a', B = 'user-b';
const json = (body) => ({ body: JSON.stringify(body) });
const as = (server) => ({
  get: (path, user) => server.request(path, { user }),
  put: (path, body, user) => server.request(path, { method: 'PUT', user, ...json(body) }),
  patch: (path, body, user) => server.request(path, { method: 'PATCH', user, ...json(body) }),
  post: (path, body, user) => server.request(path, { method: 'POST', user, ...json(body) }),
  del: (path, user) => server.request(path, { method: 'DELETE', user }),
});
const machineA = { gym: 'Gym One', name: 'Cable stack', description: '', notes: '' };
const withServer = (name, fn) => test(name, async () => { const s = createServer(); try { await fn(s, as(s)); } finally { s.close(); } });

withServer('unauthenticated requests are rejected by every route and method', async (s, c) => {
  const w = workout('x', 1);
  for (const res of [
    await c.get('/api/workouts', null), await c.put('/api/workouts', w, null), await c.del(deletePath(w), null), await c.patch('/api/workouts', w, null),
    await c.get('/api/machines', null), await c.post('/api/machines', { action: 'link' }, null), await c.put('/api/machines', machineA, null), await c.del('/api/machines?id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null),
    await c.get('/api/exercises', null), await c.post('/api/exercises', { action: 'initialize' }, null),
  ]) { assert.equal(res.status, 401); assert.match((await res.json()).signIn, /signin-with-chatgpt/); }
  assert.equal(s.sql.prepare('SELECT count(*) n FROM workouts').get().n, 0);
});

withServer('malformed or empty identity headers never authenticate', async (s, c) => {
  for (const id of ['', '   ', 'a b', 'x'.repeat(201)]) {
    const r = await s.request('/api/workouts', { user: null, headers: { 'oai-authenticated-user-id': id } });
    assert.equal(r.status, 401, JSON.stringify(id));
  }
});

withServer('workouts: one user cannot read, overwrite, patch or delete another user\'s workout', async (s, c) => {
  const active = workout('A active', 0);
  assert.equal((await c.put('/api/workouts', active, A)).status, 200);
  const done = workout('A finished', 5, true); s.seed(done, ownerOf(A));
  const listB = await (await c.get('/api/workouts', B)).json();
  assert.deepEqual(listB.workouts, []);
  assert.equal((await (await c.get('/api/workouts', A)).json()).workouts.length, 2);
  // B tries to write over A's active session id and finished workout id
  const forged = { ...active, name: 'B takeover', revision: 1 };
  assert.equal((await c.put('/api/workouts', forged, B)).status, 409);
  assert.equal((await c.patch('/api/workouts', { ...done, name: 'B edit' }, B)).status, 404);
  // B delete answers like an unknown id (idempotent no-op) and cannot remove A's rows
  assert.equal((await c.del(deletePath({ ...active, revision: 1 }), B)).status, 200);
  await c.del(deletePath(done), B);
  const rowA = s.row(active.id), rowDone = s.row(done.id);
  assert.equal(rowA.name, 'A active'); assert.equal(rowA.owner_id, ownerOf(A)); assert.equal(rowA.revision, 1);
  assert.equal(rowDone.name, 'A finished'); assert.equal(s.sql.prepare('SELECT count(*) n FROM retired_workout_ids').get().n, 0);
  assert.equal(s.sql.prepare('SELECT count(*) n FROM workout_edit_log').get().n, 0);
  // A can still edit and delete their own
  assert.equal((await c.put('/api/workouts', { ...active, name: 'A renamed', revision: 1 }, A)).status, 200);
  assert.equal((await c.del(deletePath({ ...active, revision: 2 }), A)).status, 200);
  assert.equal(s.row(active.id), null);
});

withServer('each user has their own single active session', async (s, c) => {
  const a1 = workout('A one', 0), b1 = { ...workout('B one', 0), id: '33333333-3333-4333-8333-333333333333' }, a2 = { ...workout('A two', 0), id: '66666666-6666-4666-8666-666666666666' };
  assert.equal((await c.put('/api/workouts', a1, A)).status, 200);
  assert.equal((await c.put('/api/workouts', b1, B)).status, 200);
  assert.equal((await c.put('/api/workouts', a2, A)).status, 409);
  assert.deepEqual((await (await c.get('/api/workouts', B)).json()).workouts.map(w => w.name), ['B one']);
});

withServer('exercise catalog is per user: notes, equipment and custom exercises do not cross', async (s, c) => {
  assert.equal((await c.post('/api/exercises', { action: 'initialize' }, A)).status, 200);
  assert.equal((await (await c.get('/api/exercises', B)).json()).exercises.length, 0);
  assert.equal((await c.post('/api/exercises', { action: 'initialize' }, B)).status, 200);
  const created = await (await c.post('/api/exercises', { name: 'Zottman curl special', confirmDifferent: true }, A)).json();
  assert.ok(created.exercise.id);
  const listB = (await (await c.get('/api/exercises', B)).json()).exercises;
  assert.ok(!listB.some(e => e.name === 'Zottman curl special'));
  // B cannot annotate A's exercise by id
  assert.equal((await c.post('/api/exercises', { action: 'set-note', catalogId: created.exercise.id, note: 'B was here' }, B)).status, 404);
  assert.equal((await c.post('/api/exercises', { action: 'set-equipment', catalogId: created.exercise.id, equipment: 'dumbbell' }, B)).status, 404);
  assert.equal(s.sql.prepare('SELECT note FROM exercise_catalog WHERE id = ?').get(created.exercise.id).note, null);
  // Same name can exist for both users
  const sameName = await c.post('/api/exercises', { name: 'Zottman curl special', confirmDifferent: true }, B);
  assert.equal(sameName.status, 200);
  assert.equal(s.sql.prepare("SELECT count(*) n FROM exercise_catalog WHERE normalized_key = ?").get(created.exercise.normalized_key).n, 2);
  // B's workout cannot use A's custom-only catalog entry; own entry works
  const ownerRows = s.sql.prepare("SELECT DISTINCT owner_id FROM exercise_catalog").all().map(r => r.owner_id).sort();
  assert.deepEqual(ownerRows, [ownerOf(A), ownerOf(B)]);
});

withServer('machines are per user: list, photo, link, update and delete are scoped', async (s, c) => {
  const made = await (await c.put('/api/machines', machineA, A)).json();
  const m = made.machines[0]; assert.equal(m.name, 'Cable stack');
  assert.deepEqual((await (await c.get('/api/machines', B)).json()).machines, []);
  assert.deepEqual(await (await c.get(`/api/machines?photo=${m.id}`, B)).json(), { full: null });
  assert.equal((await c.del(`/api/machines?id=${m.id}`, B)).status, 404);
  assert.equal((await c.put('/api/machines', { ...machineA, id: m.id, name: 'B rename', revision: m.revision }, B)).status, 404);
  assert.equal((await c.post('/api/machines', { action: 'link', catalogId: 'whatever', machineId: m.id }, B)).status, 404);
  assert.equal((await c.post('/api/machines', { action: 'unlink', catalogId: 'whatever', machineId: m.id }, B)).status, 404);
  assert.equal(s.sql.prepare('SELECT name FROM machines WHERE id = ?').get(m.id).name, 'Cable stack');
  // B imports a machine reusing A's machine id: ignored, A row untouched
  await c.post('/api/machines', { action: 'import', machines: [{ id: m.id, gym: 'Gym One', name: 'Cable stack' }], photos: [], links: [] }, B);
  assert.equal(s.sql.prepare('SELECT owner_id FROM machines WHERE id = ?').get(m.id).owner_id, ownerOf(A));
  assert.deepEqual((await (await c.get('/api/machines', B)).json()).machines, []);
  // Same gym+name is fine for B
  assert.equal((await c.put('/api/machines', machineA, B)).status, 200);
  assert.equal(s.sql.prepare('SELECT count(*) n FROM machines').get().n, 2);
  // A can link to own exercise and delete own machine
  await c.post('/api/exercises', { action: 'initialize' }, A);
  const cat = (await (await c.get('/api/exercises', A)).json()).exercises[0];
  const linked = await (await c.post('/api/machines', { action: 'link', catalogId: cat.id, machineId: m.id }, A)).json();
  assert.equal(linked.links.length, 1);
  assert.equal((await (await c.get('/api/machines', B)).json()).links.length, 0);
  assert.equal((await c.del(`/api/machines?id=${m.id}`, A)).status, 200);
  assert.equal(s.sql.prepare('SELECT count(*) n FROM machines').get().n, 1);
});

withServer('legacy data is claimed only by the owner account on first sign-in', async (s, c) => {
  const legacy = workout('Legacy session', 3, true); s.seed(legacy, null);
  s.sql.prepare("INSERT INTO machines (id,gym,name,name_key,description,notes,revision,created_at,updated_at) VALUES ('77777777-7777-4777-8777-777777777777','G','Old machine','oldmachine','','',1,'t','t')").run();
  s.sql.prepare("INSERT INTO exercise_catalog (id,name,normalized_key) VALUES ('old-cat','Old exercise','oldexercise')").run();
  // A stranger signs in first: sees nothing and claims nothing
  assert.deepEqual((await (await s.request('/api/workouts', { user: B })).json()).workouts, []);
  assert.deepEqual((await (await s.request('/api/machines', { user: B })).json()).machines, []);
  assert.equal(s.row(legacy.id).owner_id, null);
  // The owner signs in (email matches): everything is theirs, unchanged
  const owner = { 'oai-authenticated-user-id': 'legacy-owner-id', 'oai-authenticated-user-email': 'Owner@example.com' };
  const mine = await (await s.request('/api/workouts', { user: null, headers: owner })).json();
  assert.deepEqual(mine.workouts.map(w => w.name), ['Legacy session']);
  assert.equal(s.row(legacy.id).owner_id, 'chatgpt:legacy-owner-id');
  assert.equal(s.row(legacy.id).revision, 3);
  assert.equal(s.sql.prepare("SELECT owner_id FROM machines").get().owner_id, 'chatgpt:legacy-owner-id');
  assert.equal(s.sql.prepare("SELECT owner_id FROM exercise_catalog").get().owner_id, 'chatgpt:legacy-owner-id');
  assert.equal(s.sql.prepare("SELECT count(*) n FROM migration_log WHERE kind = 'legacy-claim'").get().n, 1);
  // Claim is one-time: repeat sign-ins do not log again, and a later user still sees nothing
  await s.request('/api/workouts', { user: null, headers: owner });
  assert.equal(s.sql.prepare("SELECT count(*) n FROM migration_log WHERE kind = 'legacy-claim'").get().n, 1);
  assert.deepEqual((await (await s.request('/api/workouts', { user: B })).json()).workouts, []);
  // Someone claiming the owner's email in a header without matching legacy rows left cannot take over claimed data
  assert.equal((await s.request('/api/workouts', { user: 'someone-else', headers: { 'oai-authenticated-user-id': 'someone-else', 'oai-authenticated-user-email': 'owner@example.com' } })).status, 200);
  assert.equal(s.row(legacy.id).owner_id, 'chatgpt:legacy-owner-id');
});

withServer('future sign-in methods: a "local:" owner is invisible to ChatGPT users and needs no schema change', async (s, c) => {
  const w = workout('Local account session', 1, true);
  s.seed(w, 'local:5b1d2c3e-0000-4000-8000-000000000000');
  assert.deepEqual((await (await c.get('/api/workouts', A)).json()).workouts, []);
  assert.deepEqual((await (await c.get('/api/workouts', '5b1d2c3e-0000-4000-8000-000000000000')).json()).workouts, []);
  assert.equal(s.row(w.id).owner_id, 'local:5b1d2c3e-0000-4000-8000-000000000000');
});
