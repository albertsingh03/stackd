import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { Miniflare } from 'miniflare';

// Local ephemeral workerd/D1 only. No app URL, remote binding or persistent state.
// Real handler imports execute through the actual Miniflare D1 binding, not an SQL adapter.
const migrationNames = ['0000_windy_roxanne_simpson', '0001_calm_iron_fist', '0002_lush_madame_hydra', '0003_workout_deletion_finality', '0004_machines_and_equipment', '0005_multi_user_ownership'];
const migrations = migrationNames.map(name => readFileSync(new URL(`../drizzle/${name}.sql`, import.meta.url), 'utf8').split('--> statement-breakpoint').map(s => s.trim()).filter(Boolean));
const apply = (db, statements) => db.batch(statements.map(sql => db.prepare(sql)));
const symbol = Symbol.for('stackd.synthetic.d1.env'), env = {};
globalThis[symbol] = env;
const hook = registerHooks({
  resolve(specifier, context, next) { return specifier === 'cloudflare:workers' ? { url: specifier, shortCircuit: true } : next(specifier, context); },
  load(url, context, next) { return url === 'cloudflare:workers' ? { format: 'module', source: "export const env = globalThis[Symbol.for('stackd.synthetic.d1.env')];", shortCircuit: true } : next(url, context); },
});
const api = await import('../app/api/workouts/route.ts');
hook.deregister(); delete globalThis[symbol];
const origin = 'https://stackd.test';
const request = (method, w) => new Request(`${origin}/api/workouts${method === 'DELETE' ? `?id=${w.id}&revision=${w.revision}` : ''}`, { method, headers: { origin, "oai-authenticated-user-id": "u1" }, ...(method === 'PUT' ? { body: JSON.stringify(w) } : {}) });
const w = { id: '11111111-1111-4111-8111-111111111111', name: 'Synthetic D1 creation', startedAt: '2026-11-11T10:00:00.000Z', completedAt: null, revision: 0, exercises: [] };

test('local D1: real migration batches, handler ABA protection, original v5 SQL, atomic failure and schema recovery', async t => {
  t.mock.method(console, 'error', () => {});
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("Synthetic only"); } };', compatibilityDate: '2026-05-15', d1Databases: { DB: 'stackd-finality-upgrade-synthetic', FRESH: 'stackd-finality-fresh-synthetic' }, d1Persist: false, outboundService: () => { throw new Error('External networking is forbidden in this test'); } });
  try {
    const db = await mf.getD1Database('DB'), fresh = await mf.getD1Database('FRESH'); env.DB = db;
    for (const statements of migrations.slice(0, 3)) await apply(db, statements);
    // Existing v5 synthetic history and catalog retain all original fields.
    await db.prepare('INSERT INTO workouts VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind('old-history', 'Legacy history', '2020-01-01', '2020-01-02', null, 16, '[{"legacy":true}]', null).run();
    await db.prepare('INSERT INTO exercise_catalog VALUES (?, ?, ?)').bind('old-catalog', 'Legacy name', 'legacyname').run();
    let before = await db.prepare('SELECT * FROM workouts').all();
    await assert.rejects(apply(db, [...migrations[3], 'SELECT * FROM intentionally_missing_table']), /no such table/);
    assert.equal(await db.prepare("SELECT name FROM sqlite_master WHERE name='retired_workout_ids'").first(), null);
    assert.deepEqual((await db.prepare('SELECT * FROM workouts').all()).results, before.results);
    await apply(db, migrations[3]); for (const statements of migrations.slice(0, 4)) await apply(fresh, statements);
    const schema = async database => (await database.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY name').all()).results;
    assert.deepEqual(await schema(db), await schema(fresh));
    assert.deepEqual((await db.prepare('SELECT * FROM workouts').all()).results, before.results);
    // Upgrade the v5 database through the later migrations; the legacy row is then claimed by the signed-in user.
    await apply(db, migrations[4]); await apply(db, migrations[5]); await apply(fresh, migrations[4]); await apply(fresh, migrations[5]);
    assert.deepEqual(await schema(db), await schema(fresh));
    await db.prepare("UPDATE workouts SET owner_id = 'chatgpt:u1' WHERE id = 'old-history'").run();
    before = await db.prepare('SELECT * FROM workouts').all();
    const created = await api.PUT(request('PUT', w)); assert.equal(created.status, 200); const saved = (await created.json()).workout;
    assert.equal(saved.revision, 1); assert.equal((await api.DELETE(request('DELETE', saved))).status, 200);
    const replay = await api.PUT(request('PUT', w)); assert.equal(replay.status, 409); assert.match((await replay.json()).error, /was deleted/);
    assert.equal(await db.prepare('SELECT id FROM workouts WHERE id=?').bind(w.id).first(), null);
    assert.equal((await api.DELETE(request('DELETE', saved))).status, 200);
    assert.equal((await db.prepare('SELECT id FROM retired_workout_ids WHERE id=?').bind(w.id).first()).id, w.id);
    // Verbatim original v5 insert SQL, not merely the new handler.
    await assert.rejects(db.prepare('INSERT INTO workouts (id, name, started_at, completed_at, active_slot, revision, exercises, timer) VALUES (?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING *').bind(w.id, w.name, w.startedAt, null, 1, '[]', null).first(), /STACKD_WORKOUT_ID_RETIRED/);
    // Failure inside AFTER DELETE must roll back the deletion, not just its metadata.
    await db.prepare("CREATE TRIGGER synthetic_retirement_failure BEFORE INSERT ON retired_workout_ids BEGIN SELECT RAISE(ABORT, 'synthetic disk failure'); END;").run();
    assert.equal((await api.DELETE(request('DELETE', { id: 'old-history', revision: 16 }))).status, 503);
    assert.deepEqual((await db.prepare('SELECT * FROM workouts').all()).results, before.results);
    await db.prepare('DROP TRIGGER synthetic_retirement_failure').run();
    assert.equal((await api.DELETE(request('DELETE', { id: 'old-history', revision: 16 }))).status, 200);
    assert.equal((await db.prepare('SELECT count(*) AS n FROM retired_workout_ids').first()).n, 2);
    assert.equal((await db.prepare('SELECT count(*) AS n FROM exercise_catalog').first()).n, 1);
    assert.equal((await api.PUT(request('PUT', { ...w, id: '33333333-3333-4333-8333-333333333333' }))).status, 200);
    // Capture all application tables in one read transaction. This synthetic
    // backup test does not reclassify the user's existing v5 logical backup.
    const tables = ['workouts', 'exercise_catalog', 'retired_workout_ids'];
    const snapshot = await db.batch(tables.map(name => db.prepare(`SELECT * FROM ${name} ORDER BY id`)));
    const importStatements = snapshot.flatMap((table, i) => table.results.map(row => fresh.prepare(`INSERT INTO ${tables[i]} VALUES (${Object.keys(row).map(() => '?').join(',')})`).bind(...Object.values(row))));
    await fresh.batch(importStatements);
    const restored = await fresh.batch(tables.map(name => fresh.prepare(`SELECT * FROM ${name} ORDER BY id`)));
    assert.deepEqual(restored.map(t => t.results), snapshot.map(t => t.results));
    for (const metadataFirst of [true, false]) {
      const live = fresh.prepare("INSERT INTO workouts VALUES ('contradiction','x','start','end',NULL,7,'[]',NULL,NULL)");
      const retirement = fresh.prepare("INSERT INTO retired_workout_ids VALUES ('contradiction')");
      await assert.rejects(fresh.batch(metadataFirst ? [retirement, live] : [live, retirement]), /STACKD_WORKOUT_ID_(RETIRED|STILL_LIVE)/);
      assert.equal(await fresh.prepare("SELECT id FROM workouts WHERE id='contradiction'").first(), null);
      assert.equal(await fresh.prepare("SELECT id FROM retired_workout_ids WHERE id='contradiction'").first(), null);
    }
  } finally { delete env.DB; await mf.dispose(); }
});
