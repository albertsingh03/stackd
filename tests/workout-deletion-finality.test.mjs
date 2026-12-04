import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { api, createServer, workout, deletePath, deferred, origin } from './support/workouts-server.mjs';
let server;
beforeEach(t => { server = createServer(); t.mock.method(console, 'error', () => {}); });
afterEach(() => server.close());
const put = w => server.request('/api/workouts', { method: 'PUT', body: JSON.stringify(w) });
const retire = w => server.request(deletePath(w), { method: 'DELETE' });
const retired = id => !!server.sql.prepare('SELECT id FROM retired_workout_ids WHERE id = ?').get(id);

test('finality: exact lost creation replay cannot resurrect or reuse a deleted revision (known ABA regression)', async () => {
  const initial = workout('Original creation', 0);
  const created = await put(initial); assert.equal(created.status, 200);
  const saved = (await created.json()).workout; assert.equal(saved.revision, 1);
  assert.equal((await retire(saved)).status, 200); assert.equal(retired(saved.id), true);
  const replay = await put(initial); assert.equal(replay.status, 409);
  assert.match((await replay.json()).error, /was deleted/); assert.equal(replay.headers.get('cache-control'), 'no-store');
  assert.equal(server.row(saved.id), null);
  assert.equal((await retire(saved)).status, 200); assert.equal(server.row(saved.id), null);
  assert.equal(server.sql.prepare('SELECT count(*) AS n FROM retired_workout_ids').get().n, 1);
});

test('finality: changed revision-zero payload and nonzero stale saves cannot reuse a retired UUID', async () => {
  const w = workout(); server.seed(w); assert.equal((await retire(w)).status, 200);
  for (const revision of [0, 1, 2, 3, 99]) assert.equal((await put({ ...w, revision, name: `Changed ${revision}` })).status, 409);
  assert.equal(server.row(w.id), null); assert.equal(retired(w.id), true);
});

test('finality: legitimate fresh UUID still creates and lost-response retry increments only once', async () => {
  const w = workout(); server.seed(w); await retire(w);
  const fresh = { ...w, id: '33333333-3333-4333-8333-333333333333', revision: 0 };
  for (let i = 0; i < 3; i++) { const r = await put(fresh); assert.equal(r.status, 200); assert.equal((await r.json()).workout.revision, 1); }
  assert.equal(retired(fresh.id), false); assert.equal(server.row(fresh.id).revision, 1);
});

test('finality: stale and invalid deletes do not retire existing identities; update and replay still work', async () => {
  const w = workout('Live record', 4); server.seed(w);
  assert.equal((await retire({ ...w, revision: 3 })).status, 409); assert.equal(retired(w.id), false);
  assert.equal((await retire({ ...w, revision: 0 })).status, 400); assert.equal(retired(w.id), false);
  const edit = { ...w, name: 'Legitimate update' };
  for (let i = 0; i < 2; i++) assert.equal((await put(edit)).status, 200);
  assert.equal(server.row(w.id).revision, 5); assert.equal(retired(w.id), false);
});

test('finality: ensure-absent for a never-existing UUID does not reserve it or promise historical protection', async () => {
  const w = workout('Unseen identity', 0);
  assert.equal((await retire({ ...w, revision: 1 })).status, 200); assert.equal(retired(w.id), false);
  assert.equal((await put(w)).status, 200);
});

test('finality: PUT paused before INSERT is fenced when another request creates then deletes the same identity', async () => {
  const w = workout('Creation race', 0), entered = deferred(), release = deferred(); let paused = false;
  server.beforeQuery = async ({ query }) => { if (query.startsWith('INSERT') && !paused) { paused = true; entered.resolve(); await release.promise; } };
  const delayed = put(w); await entered.promise;
  const first = await put(w); assert.equal(first.status, 200); const saved = (await first.json()).workout;
  assert.equal((await retire(saved)).status, 200);
  release.resolve(); assert.equal((await delayed).status, 409); assert.equal(server.row(w.id), null); assert.equal(retired(w.id), true);
});

test('finality: duplicate concurrent revision-zero replays after deletion all remain conflicts', async () => {
  const w = workout('Replay swarm', 0), saved = (await (await put(w)).json()).workout; await retire(saved);
  const responses = await Promise.all(Array.from({ length: 5 }, () => put(w)));
  assert.deepEqual(responses.map(r => r.status), [409, 409, 409, 409, 409]); assert.equal(server.row(w.id), null);
});

test('finality: a failed retirement write rolls back DELETE and returns 503, then a later retry works', async () => {
  const w = workout(); server.seed(w); const before = server.row(w.id);
  server.sql.exec("CREATE TRIGGER synthetic_retirement_failure BEFORE INSERT ON retired_workout_ids BEGIN SELECT RAISE(ABORT, 'synthetic storage failure'); END;");
  assert.equal((await retire(w)).status, 503); assert.deepEqual(server.row(w.id), before); assert.equal(retired(w.id), false);
  server.sql.exec('DROP TRIGGER synthetic_retirement_failure');
  assert.equal((await retire(w)).status, 200); assert.equal(server.row(w.id), null); assert.equal(retired(w.id), true);
});

test('finality: unknown post-commit DELETE error is not success; exact retry proves absence without losing retirement', async () => {
  const w = workout(); server.seed(w);
  server.afterQuery = ({ query }) => { if (query.startsWith('DELETE')) { server.afterQuery = null; throw new Error('Synthetic response failure after commit'); } };
  assert.equal((await retire(w)).status, 503); assert.equal(server.row(w.id), null); assert.equal(retired(w.id), true);
  assert.equal((await retire(w)).status, 200); assert.equal((await put({ ...w, revision: 0 })).status, 409);
});

test('finality: database read, insert and missing retirement storage failures remain 503', async () => {
  const w = workout('Unsaved', 0);
  for (const kind of ['SELECT', 'INSERT']) {
    server.beforeQuery = ({ query }) => { if (query.startsWith(kind)) throw new Error('Synthetic unavailable'); };
    assert.equal((await put(w)).status, 503); assert.equal(server.row(w.id), null);
  }
  server.beforeQuery = null; server.sql.exec('DROP TABLE retired_workout_ids');
  assert.equal((await put(w)).status, 503); assert.equal(server.row(w.id), null);
});

test('finality: Origin and payload validation still precede retired-ID or workout database access', async () => {
  const w = workout(); server.seed(w); await retire(w); server.operations.length = 0;
  for (const method of ['PUT', 'DELETE']) for (const supplied of [undefined, 'https://other.test', 'null']) {
    const headers = supplied === undefined ? {} : { origin: supplied };
    const response = await api[method](new Request(`${origin}${method === 'DELETE' ? deletePath(w) : '/api/workouts'}`, { method, headers, ...(method === 'PUT' ? { body: JSON.stringify({ ...w, revision: 0 }) } : {}) }));
    assert.equal(response.status, 403);
  }
  assert.equal((await put({ ...w, revision: -1 })).status, 400); assert.equal(server.operations.length, 0);
});

test('finality: retiring history does not alter active row, catalog, or GET response shape', async () => {
  const active = workout(), history = workout('Old history', 7, true); server.seed(active); server.seed(history);
  server.sql.prepare('INSERT INTO exercise_catalog VALUES (?, ?, ?)').run('catalog-id', 'Synthetic press', 'syntheticpress');
  const before = server.row(active.id); assert.equal((await retire(history)).status, 200);
  assert.deepEqual(server.row(active.id), before); assert.equal(server.sql.prepare('SELECT count(*) AS n FROM exercise_catalog').get().n, 1);
  const result = await (await server.request()).json(); assert.deepEqual(Object.keys(result).sort(), ['nextCursor', 'workouts']);
  assert.deepEqual(result.workouts.map(w => w.id), [active.id]); assert.equal(retired(history.id), true);
});
