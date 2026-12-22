import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';

// Import the unmodified application route and its real validation/helper modules.
// Only the Cloudflare environment binding is substituted, not SQL or handler logic.
const symbol = Symbol.for('stackd.synthetic.worker.env');
const env = {};
globalThis[symbol] = env;
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') return { url: specifier, shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'cloudflare:workers') return { format: 'module', source: "export const env = globalThis[Symbol.for('stackd.synthetic.worker.env')];", shortCircuit: true };
    return next(url, context);
  },
});
export const api = await import('../../app/api/workouts/route.ts');
export const machinesApi = await import('../../app/api/machines/route.ts');
export const exercisesApi = await import('../../app/api/exercises/route.ts');
export const foodApi = await import('../../app/api/food/route.ts');
hook.deregister();
delete globalThis[symbol];
export const origin = 'https://stackd.test';
export const DEFAULT_USER = 'user-default';
export const ownerOf = userId => `chatgpt:${userId}`;
export function createServer() {
  const sql = new DatabaseSync(':memory:');
  const migrations = new URL('../../drizzle/', import.meta.url);
  for (const file of readdirSync(migrations).filter(f => f.endsWith('.sql')).sort()) sql.exec(readFileSync(new URL(file, migrations), 'utf8'));
  const operations = [];
  const server = {
    sql, operations, beforeQuery: null, afterQuery: null,
    seed(w, owner = ownerOf(DEFAULT_USER)) {
      sql.prepare('INSERT INTO workouts(id, name, started_at, completed_at, active_slot, revision, exercises, timer, owner_id) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(w.id, w.name, w.startedAt, w.completedAt, w.completedAt ? null : 1, w.revision, JSON.stringify(w.exercises), w.timer ? JSON.stringify(w.timer) : null, owner);
    },
    row(id) { const row = sql.prepare('SELECT * FROM workouts WHERE id = ?').get(id); return row ? { ...row } : null; },
    close() { sql.close(); delete env.DB; },
    async request(path = '/api/workouts', options = {}) {
      const url = new URL(path, origin);
      assert.equal(url.origin, origin, 'Synthetic requests may not leave the test origin');
      const route = { '/api/workouts': api, '/api/machines': machinesApi, '/api/exercises': exercisesApi, '/api/food': foodApi }[url.pathname];
      assert.ok(route, 'Synthetic requests may only reach the app API routes');
      const method = options.method || 'GET';
      assert.ok(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method));
      const { user, ...init } = options;
      const headers = new Headers(init.headers);
      if (user !== null && !headers.has('oai-authenticated-user-id')) {
        headers.set('oai-authenticated-user-id', user === undefined ? DEFAULT_USER : user);
        headers.set('oai-authenticated-user-email', `${user === undefined ? DEFAULT_USER : user}@example.test`);
      }
      if (!headers.has('origin')) headers.set('origin', origin);
      // Direct invocation: no network, app server, Wrangler, or persisted database.
      return route[method](new Request(url, { ...init, headers }));
    },
  };
  env.DB = {
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const out = [];
        for (const st of statements) { const q = st.query; const b = st.bindings; const stmt = sql.prepare(q); out.push(/\bRETURNING\b/i.test(q) ? { results: stmt.all(...b) } : (stmt.run(...b), { results: [] })); }
        sql.exec('COMMIT'); return out;
      } catch (e) { sql.exec('ROLLBACK'); throw e; }
    },
    prepare(query) {
      let bindings = [];
      const statement = {
        bind(...values) { bindings = values; return statement; },
        async first() {
          const operation = { query, bindings: [...bindings] }; operations.push(operation);
          await server.beforeQuery?.(operation);
          const result = sql.prepare(query).get(...bindings) ?? null;
          await server.afterQuery?.(operation, result);
          return result;
        },
        async run() {
          const operation = { query, bindings: [...bindings] }; operations.push(operation);
          await server.beforeQuery?.(operation);
          const info = sql.prepare(query).run(...bindings);
          return { success: true, meta: { changes: Number(info.changes) } };
        },
        get query() { return query; }, get bindings() { return bindings; },
        async all() {
          const operation = { query, bindings: [...bindings] }; operations.push(operation);
          await server.beforeQuery?.(operation);
          const results = sql.prepare(query).all(...bindings);
          await server.afterQuery?.(operation, results);
          return { results };
        },
      };
      return statement;
    },
  };
  return server;
}
export function workout(name = 'Synthetic active', revision = 2, completed = false) {
  return {
    id: completed ? '22222222-2222-4222-8222-222222222222' : '11111111-1111-4111-8111-111111111111',
    name, startedAt: '2026-11-11T10:00:00.000Z', completedAt: completed ? '2026-11-11T10:01:00.000Z' : null, revision,
    timer: { elapsedMs: 0, runningSince: null, lastActivityAt: null },
    exercises: completed ? [{ id: '44444444-4444-4444-8444-444444444444', name: 'Synthetic press', sets: [{ id: '55555555-5555-4555-8555-555555555555', weight: '20', reps: '5', done: true }] }] : [],
  };
}
export const deletePath = w => `/api/workouts?id=${encodeURIComponent(w.id)}&revision=${w.revision}`;
export function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
