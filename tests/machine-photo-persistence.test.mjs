import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from './support/workouts-server.mjs';

test('machine photo requires a name, survives a separate read, and leaves workout storage alone', async () => {
  const s = createServer();
  const photo = { thumb: 'data:image/jpeg;base64,/9j/', full: 'data:image/jpeg;base64,/9j/4A==' };
  const save = name => s.request('/api/machines', { method: 'PUT', body: JSON.stringify({ name, photo }) });
  try {
    assert.equal((await save('  ')).status, 400);
    assert.deepEqual(await (await s.request('/api/machines')).json(), { machines: [], links: [] });
    const saved = await save('Demo plate-loaded row');
    assert.equal(saved.status, 200);
    const { machines: [machine] } = await saved.json();
    assert.equal(machine.hasPhoto, true);
    const { machines: [reopened] } = await (await s.request('/api/machines')).json();
    assert.equal(reopened.id, machine.id);
    assert.equal(reopened.thumb, photo.thumb);
    assert.deepEqual(await (await s.request(`/api/machines?photo=${machine.id}`)).json(), { full: photo.full });
    assert.equal(s.sql.prepare('SELECT count(*) AS n FROM workouts').get().n, 0);
  } finally { s.close(); }
});

test('photo replacement is owner scoped, rejects an old revision, and preserves metadata and links', async () => {
  const s = createServer();
  const photo = { thumb: 'data:image/jpeg;base64,/9j/', full: 'data:image/jpeg;base64,/9j/4A==' };
  const replacement = { thumb: 'data:image/jpeg;base64,/9j/4g==', full: 'data:image/jpeg;base64,/9j/8A==' };
  const put = body => s.request('/api/machines', { method: 'PUT', body: JSON.stringify(body) });
  const patch = (body, user) => s.request('/api/machines', { method: 'PATCH', user, body: JSON.stringify(body) });
  try {
    const result = await put({ name: 'Demo seated row', gym: 'Synthetic gym', description: 'Seat three', notes: 'Test note', photo });
    assert.equal(result.status, 200);
    const { machines: [before] } = await result.json();
    s.sql.prepare('INSERT INTO exercise_catalog (id,name,normalized_key,owner_id) VALUES (?,?,?,?)')
      .run('test-row', 'Seated row', 'seatedrow', 'chatgpt:user-default');
    assert.equal((await s.request('/api/machines', { method: 'POST', body: JSON.stringify({ action: 'link', catalogId: 'test-row', machineId: before.id }) })).status, 200);
    const change = { id: before.id, revision: before.revision, photo: replacement };
    assert.equal((await patch(change, 'someone-else')).status, 409);
    assert.equal((await patch({ ...change, name: 'Unintended rename' })).status, 400);
    const changed = await patch(change);
    assert.equal(changed.status, 200);
    assert.deepEqual(await changed.json(), { machines: [{ ...before, revision: before.revision + 1, thumb: replacement.thumb }], links: [{ catalogId: 'test-row', machineId: before.id }] });
    assert.equal((await patch({ ...change, photo })).status, 409);
    assert.deepEqual(await (await s.request(`/api/machines?photo=${before.id}`)).json(), { full: replacement.full });
  } finally { s.close(); }
});
