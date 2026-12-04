import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createServer, workout, deletePath } from './support/workouts-server.mjs';
let server;
beforeEach(() => { server = createServer(); });
afterEach(() => { server.close(); });
test('actual DELETE: a committed deletion with a dropped response can be retried exactly', async () => {
  const w = workout(); server.seed(w);
  const path = deletePath(w);
  const lostResponse = await server.request(path, { method: 'DELETE' });
  assert.equal(lostResponse.status, 200); assert.equal(server.row(w.id), null);
  // Deliberately discard the first response without reading/acknowledging it.
  const retry = await server.request(path, { method: 'DELETE' });
  assert.equal(retry.status, 200); assert.deepEqual(await retry.json(), { deleted: true });
  assert.equal(server.row(w.id), null);
});

test('actual DELETE: a still-existing newer revision is 409 and unchanged', async () => {
  const w = workout('Changed elsewhere', 7); server.seed(w); const before = server.row(w.id);
  const response = await server.request(deletePath({ ...w, revision: 6 }), { method: 'DELETE' });
  assert.equal(response.status, 409); assert.match((await response.json()).error, /changed elsewhere/);
  assert.deepEqual(server.row(w.id), before);
});

test('actual DELETE: absent identity is idempotent without touching unrelated workouts', async () => {
  const active = workout(), history = workout('Other history', 4, true); server.seed(active); server.seed(history);
  const before = [server.row(active.id), server.row(history.id)];
  const path = deletePath({ id: '33333333-3333-4333-8333-333333333333', revision: 5 });
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await server.request(path, { method: 'DELETE' });
    assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  assert.deepEqual([server.row(active.id), server.row(history.id)], before);
});

test('actual DELETE: missing, foreign, and null origins are denied before database access even for absence', async () => {
  const { api, origin } = await import('./support/workouts-server.mjs');
  const w = workout(); server.seed(w); const before = server.row(w.id);
  for (const id of [w.id, 'absent']) for (const supplied of [undefined, 'https://other.test', 'null', 'http://stackd.test']) {
    const response = await api.DELETE(new Request(`${origin}${deletePath({ id, revision: 2 })}`, { method: 'DELETE', headers: supplied === undefined ? {} : { origin: supplied } }));
    assert.equal(response.status, 403);
  }
  assert.equal(server.operations.length, 0); assert.deepEqual(server.row(w.id), before);
});

test('actual DELETE: invalid identity or revision is rejected without database access', async () => {
  for (const query of ['revision=2', 'id=', 'id=absent', 'id=absent&revision=0', 'id=absent&revision=-1', 'id=absent&revision=2.5', 'id=absent&revision=NaN']) {
    assert.equal((await server.request(`/api/workouts?${query}`, { method: 'DELETE' })).status, 400);
  }
  assert.equal(server.operations.length, 0);
});

test('actual DELETE: failed deletion stays 503 and preserves the row', async t => {
  t.mock.method(console, 'error', () => {});
  const w = workout(); server.seed(w); const before = server.row(w.id);
  server.beforeQuery = () => { throw new Error('Synthetic database unavailable'); };
  assert.equal((await server.request(deletePath(w), { method: 'DELETE' })).status, 503);
  assert.deepEqual(server.row(w.id), before);
});

test('actual DELETE: failed absence lookup stays 503 rather than assuming success', async t => {
  t.mock.method(console, 'error', () => {});
  server.beforeQuery = ({ query }) => { if (query.startsWith('SELECT')) throw new Error('Synthetic lookup unavailable'); };
  assert.equal((await server.request(deletePath(workout()), { method: 'DELETE' })).status, 503);
  assert.equal(server.operations.length, 2);
});

test('actual DELETE: simultaneous duplicate confirmations converge without affecting another row', async () => {
  const { deferred } = await import('./support/workouts-server.mjs');
  const w = workout(), other = workout('Other history', 8, true); server.seed(w); server.seed(other);
  const before = server.row(other.id), ready = deferred(); let count = 0;
  server.beforeQuery = async ({ query }) => { if (query.startsWith('DELETE')) { if (++count === 2) ready.resolve(); await ready.promise; } };
  const responses = await Promise.all([server.request(deletePath(w), { method: 'DELETE' }), server.request(deletePath(w), { method: 'DELETE' })]);
  assert.deepEqual(responses.map(r => r.status), [200, 200]); assert.equal(server.row(w.id), null); assert.deepEqual(server.row(other.id), before);
});

test('actual PUT winning before DELETE keeps its newer revision and the stale delete conflicts', async () => {
  const { deferred } = await import('./support/workouts-server.mjs');
  const w = workout(); server.seed(w); const entered = deferred(), release = deferred();
  server.beforeQuery = async ({ query }) => { if (query.startsWith('DELETE')) { entered.resolve(); await release.promise; } };
  const deletion = server.request(deletePath(w), { method: 'DELETE' }); await entered.promise;
  const update = await server.request('/api/workouts', { method: 'PUT', body: JSON.stringify({ ...w, name: 'Newer saved edit' }) });
  assert.equal(update.status, 200); release.resolve(); assert.equal((await deletion).status, 409);
  assert.equal(server.row(w.id).revision, 3); assert.equal(server.row(w.id).name, 'Newer saved edit');
});

test('actual DELETE winning during PUT keeps the record absent and stale save conflicts', async () => {
  const { deferred } = await import('./support/workouts-server.mjs');
  const w = workout(); server.seed(w); const entered = deferred(), release = deferred();
  server.beforeQuery = async ({ query }) => { if (query.startsWith('UPDATE')) { entered.resolve(); await release.promise; } };
  const save = server.request('/api/workouts', { method: 'PUT', body: JSON.stringify({ ...w, name: 'Delayed edit' }) }); await entered.promise;
  assert.equal((await server.request(deletePath(w), { method: 'DELETE' })).status, 200);
  release.resolve(); assert.equal((await save).status, 409); assert.equal(server.row(w.id), null);
  assert.equal((await server.request('/api/workouts', { method: 'PUT', body: JSON.stringify(w) })).status, 409);
});

test('actual DELETE: another deletion between revision miss and lookup can satisfy absence', async () => {
  const w = workout('Changed elsewhere', 4); server.seed(w);
  server.afterQuery = async ({ query }, result) => {
    if (query.startsWith('DELETE') && result === null) {
      server.afterQuery = null;
      assert.equal((await server.request(deletePath(w), { method: 'DELETE' })).status, 200);
    }
  };
  assert.equal((await server.request(deletePath({ ...w, revision: 3 }), { method: 'DELETE' })).status, 200);
  assert.equal(server.row(w.id), null);
});

test('actual DELETE: an identity inserted between a no-match delete and lookup is retained as a conflict', async () => {
  const w = workout();
  server.afterQuery = ({ query }, result) => { if (query.startsWith('DELETE') && result === null) { server.afterQuery = null; server.seed(w); } };
  assert.equal((await server.request(deletePath(w), { method: 'DELETE' })).status, 409);
  assert.equal(server.row(w.id).revision, w.revision);
});

test('actual DELETE: an existing identity changed between a no-match delete and lookup remains a conflict', async () => {
  const w = workout('Other revision', 4); server.seed(w);
  server.afterQuery = async ({ query }, result) => {
    if (query.startsWith('DELETE') && result === null) {
      server.afterQuery = null;
      assert.equal((await server.request('/api/workouts', { method: 'PUT', body: JSON.stringify({ ...w, name: 'Latest edit' }) })).status, 200);
    }
  };
  assert.equal((await server.request(deletePath({ ...w, revision: 3 }), { method: 'DELETE' })).status, 409);
  assert.equal(server.row(w.id).revision, 5); assert.equal(server.row(w.id).name, 'Latest edit');
});
