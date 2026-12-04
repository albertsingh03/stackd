import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
const files = ['0000_windy_roxanne_simpson', '0001_calm_iron_fist', '0002_lush_madame_hydra', '0003_workout_deletion_finality'];
const migrations = files.map(f => readFileSync(new URL(`../drizzle/${f}.sql`, import.meta.url), 'utf8'));
const apply = (db, sql) => { db.exec('BEGIN'); try { db.exec(sql); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };
function v5() { const db = new DatabaseSync(':memory:'); migrations.slice(0, 3).forEach(sql => apply(db, sql)); return db; }
const insert = (db, id = 'old', active = null, rev = 7) => db.prepare('INSERT INTO workouts VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, 'Preserve exact name', '2026-11-01', active ? null : '2026-11-02', active, rev, '[{"legacy":"unchanged"}]', '{"legacyTimer":true}');
const rows = db => db.prepare('SELECT * FROM workouts ORDER BY id').all();
const guardNames = ['retired_workout_ids_reject_live_insert', 'workouts_reject_retired_id_insert', 'workouts_reject_retired_id_update', 'workouts_retire_id_after_delete'];

test('migration: fresh chain and v5 upgrade have matching schema with four retirement guards', () => {
  const fresh = new DatabaseSync(':memory:'), upgrade = v5();
  try {
    migrations.forEach(sql => apply(fresh, sql)); apply(upgrade, migrations[3]);
    const schema = db => db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY name").all();
    assert.deepEqual(schema(fresh), schema(upgrade));
    assert.deepEqual(upgrade.prepare("SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name").all().map(r => r.name), guardNames);
    assert.equal(upgrade.prepare('PRAGMA quick_check').get().quick_check, 'ok');
  } finally { fresh.close(); upgrade.close(); }
});

test('migration: v5 synthetic rows, active uniqueness, catalog uniqueness, indexes and not-null constraints survive unchanged', () => {
  const db = v5(); try {
    insert(db, 'active', 1, 12); insert(db, 'history');
    db.prepare('INSERT INTO exercise_catalog VALUES (?,?,?)').run('catalog', 'Historical name', 'historicalname');
    const before = rows(db), catalog = db.prepare('SELECT * FROM exercise_catalog').all();
    const indexes = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='index' ORDER BY name").all();
    apply(db, migrations[3]); assert.deepEqual(rows(db), before); assert.deepEqual(db.prepare('SELECT * FROM exercise_catalog').all(), catalog);
    for (const index of indexes) assert.deepEqual(db.prepare('SELECT name, sql FROM sqlite_master WHERE name=?').get(index.name), index);
    assert.throws(() => insert(db, 'second-active', 1), /UNIQUE/);
    assert.throws(() => db.prepare('INSERT INTO exercise_catalog VALUES (?,?,?)').run('other', 'Other name', 'historicalname'), /UNIQUE/);
    assert.throws(() => db.exec('INSERT INTO retired_workout_ids VALUES (NULL)'), /NOT NULL/);
    assert.throws(() => db.exec("UPDATE workouts SET name=NULL WHERE id='history'"), /NOT NULL/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM retired_workout_ids').get().n, 0);
  } finally { db.close(); }
});

test('migration: original v5 INSERT/DELETE SQL is protected despite older server error handling', () => {
  const db = v5(); try {
    insert(db); apply(db, migrations[3]);
    assert.equal(db.prepare('DELETE FROM workouts WHERE id = ? AND revision = ? RETURNING id').get('old', 7).id, 'old');
    const originalInsert = 'INSERT INTO workouts (id, name, started_at, completed_at, active_slot, revision, exercises, timer) VALUES (?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING *';
    assert.throws(() => db.prepare(originalInsert).get('old', 'Delayed creation', '2026-11-01', null, 1, '[]', null), /STACKD_WORKOUT_ID_RETIRED/);
    assert.equal(rows(db).length, 0); assert.equal(db.prepare('SELECT id FROM retired_workout_ids').get().id, 'old');
    assert.ok(db.prepare(originalInsert).get('fresh', 'New creation', '2026-11-11', null, 1, '[]', null));
  } finally { db.close(); }
});

test('migration: historical IDs absent before upgrade are explicitly not protected', () => {
  const db = v5(); try {
    insert(db); db.exec("DELETE FROM workouts WHERE id='old'"); apply(db, migrations[3]); insert(db);
    assert.equal(rows(db).length, 1); assert.equal(db.prepare('SELECT count(*) AS n FROM retired_workout_ids').get().n, 0);
  } finally { db.close(); }
});

test('migration: a migration failure rolls back table and all guards, preserving original rows and schema', () => {
  const db = v5(); try {
    insert(db); const before = rows(db), schema = db.prepare('SELECT * FROM sqlite_master ORDER BY name').all();
    assert.throws(() => apply(db, migrations[3] + '\nSELECT * FROM intentionally_missing_table;'), /no such table/);
    assert.deepEqual(rows(db), before); assert.deepEqual(db.prepare('SELECT * FROM sqlite_master ORDER BY name').all(), schema);
    apply(db, migrations[3]); assert.deepEqual(rows(db), before);
  } finally { db.close(); }
});

test('migration: aborted DELETE transaction rolls back row and retirement together', () => {
  const db = v5(); try {
    insert(db); apply(db, migrations[3]);
    assert.throws(() => apply(db, "DELETE FROM workouts WHERE id='old'; SELECT * FROM intentionally_missing_table;"), /no such table/);
    assert.equal(rows(db).length, 1); assert.equal(db.prepare('SELECT count(*) AS n FROM retired_workout_ids').get().n, 0);
  } finally { db.close(); }
});

test('migration: direct insert, replace, ignore and ID rename cannot bypass retirement with recursion on or off', () => {
  for (const recursion of ['OFF', 'ON']) {
    const db = v5(); try {
      apply(db, migrations[3]); db.exec(`PRAGMA recursive_triggers=${recursion}`); insert(db); db.exec("DELETE FROM workouts WHERE id='old'");
      for (const modifier of ['', 'OR REPLACE', 'OR IGNORE']) assert.throws(() => db.exec(`INSERT ${modifier} INTO workouts VALUES ('old','x','start',NULL,1,1,'[]',NULL)`), /STACKD_WORKOUT_ID_RETIRED/);
      insert(db, 'fresh'); assert.throws(() => db.exec("UPDATE workouts SET id='old' WHERE id='fresh'"), /STACKD_WORKOUT_ID_RETIRED/);
      assert.equal(rows(db)[0].id, 'fresh');
    } finally { db.close(); }
  }
});

test('migration: fresh-destination restore includes live rows and retirement with guards active before import', () => {
  const db = v5(), restored = v5(); try {
    apply(db, migrations[3]); insert(db); insert(db, 'retained'); db.exec("DELETE FROM workouts WHERE id='old'");
    apply(restored, migrations[3]);
    restored.exec('BEGIN');
    for (const name of ['workouts', 'exercise_catalog', 'retired_workout_ids']) for (const row of db.prepare(`SELECT * FROM ${name}`).all()) restored.prepare(`INSERT INTO ${name} VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row));
    restored.exec('COMMIT'); assert.deepEqual(rows(restored), rows(db));
    assert.throws(() => insert(restored, 'old'), /STACKD_WORKOUT_ID_RETIRED/);
    assert.equal(restored.prepare('SELECT id FROM retired_workout_ids').get().id, 'old');
    assert.equal(restored.prepare('PRAGMA quick_check').get().quick_check, 'ok');
  } finally { db.close(); restored.close(); }
});

test('migration: contradictory live+retired snapshot fails atomically in both import orders, without pruning', () => {
  for (const metadataFirst of [true, false]) {
    const db = v5(); try {
      apply(db, migrations[3]);
      const live = "INSERT INTO workouts VALUES ('conflict','x','start','end',NULL,5,'[]',NULL);";
      const retirement = "INSERT INTO retired_workout_ids VALUES ('conflict');";
      assert.throws(() => apply(db, metadataFirst ? retirement + live : live + retirement), /STACKD_WORKOUT_ID_(RETIRED|STILL_LIVE)/);
      assert.equal(rows(db).length, 0); assert.equal(db.prepare('SELECT count(*) AS n FROM retired_workout_ids').get().n, 0);
    } finally { db.close(); }
  }
});
