import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createServer, workout } from './support/workouts-server.mjs';

// Mounted real React/Radix component boundaries with strictly synthetic transport
// and in-memory jsdom session storage. No browser, API server, or live data.
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const key of ['window', 'self', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLFormElement', 'HTMLSelectElement', 'Element', 'Node', 'NodeFilter', 'DocumentFragment', 'MutationObserver', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'getComputedStyle', 'sessionStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'getComputedStyle' ? dom.window[key].bind(dom.window) : dom.window[key] });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = callback => setTimeout(callback, 0);
globalThis.cancelAnimationFrame = clearTimeout;
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
HTMLElement.prototype.scrollIntoView = function () {};
HTMLElement.prototype.hasPointerCapture = () => false;
HTMLElement.prototype.setPointerCapture = function () {};
HTMLElement.prototype.releasePointerCapture = function () {};
const { createRoot } = await import('react-dom/client');
const { default: WorkoutApp } = await import('../components/workout-app.tsx');
const { workoutSchema } = await import('../lib/workouts.ts');
const { toast } = await import('sonner');
const KEY = 'stackd.unsaved-workout.v1';
const realNow = Date.now;
Date.now = () => Date.parse('2026-11-11T10:05:00.000Z');
after(() => { Date.now = realNow; dom.window.close(); });
const requests = [];
const mounts = new Set();
globalThis.fetch = (url, options = {}) => {
  // A fetch implementation that ignores AbortSignal deliberately exercises guards.
  assert.ok(String(url).startsWith('/api/workouts') || url === '/api/exercises', 'Only mocked app requests are allowed');
  return new Promise((resolve, reject) => requests.push({ url, options, resolve, reject }));
};
const response = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
async function settle(request, body, status = 200) { await act(async () => { request.resolve(response(body, status)); await tick(); }); }
async function reject(request, error = new Error('Synthetic response dropped after server commit')) { await act(async () => { request.reject(error); await tick(); }); }
const calls = method => requests.filter(r => (r.options.method || 'GET') === method);
function request(method = 'GET', pathname = '/api/workouts') {
  const result = requests.find(r => !r.used && String(r.url).split('?')[0] === pathname && (r.options.method || 'GET') === method);
  assert.ok(result, `Missing ${method} ${pathname}`); result.used = true; return result;
}
async function mount() {
  const container = document.createElement('div'); document.body.append(container);
  const root = createRoot(container);
  const app = { container, async unmount() { if (!mounts.delete(app)) return; await act(async () => root.unmount()); container.remove(); } };
  mounts.add(app);
  await act(async () => { root.render(React.createElement(WorkoutApp)); await tick(); });
  return app;
}
async function click(element) { assert.ok(element, 'Button exists'); await act(async () => { element.click(); await tick(); }); }
async function input(element, value) { assert.ok(element); await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, value); element.dispatchEvent(new Event('input', { bubbles: true })); await tick(); }); }
const button = (text, scope = document) => [...scope.querySelectorAll('button')].find(b => b.textContent.trim() === text);
const alert = () => document.querySelector('[role="alertdialog"]');
const nameInput = () => document.querySelector('[aria-label="Workout name"]');
const currentTab = () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
async function tab(text) { const target = button(text); assert.ok(target); await act(async () => { target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); await tick(); }); }
async function loaded(data, seed = true) { data.forEach(w => { workoutSchema.parse(w); if (seed) server.seed(w); }); const app = await mount(); await respond(request()); await settle(request('POST', '/api/exercises'), { exercises: [] }); return app; }
async function discard() { await click(button('Discard session')); assert.ok(alert()); }
async function deleteHistory(name = 'Synthetic history') { await tab('History'); await click(button(name)); await click(button('Delete workout', document.querySelector('[role="dialog"]'))); assert.ok(alert()); }
async function confirm() { await click(button('Delete workout', alert())); }
async function saveAfterDelay() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); }); return request('PUT'); }


function assertDelete(request, w, revision = w.revision) {
  const url = new URL(request.url, 'http://localhost');
  assert.equal(url.searchParams.get('id'), w.id); assert.equal(url.searchParams.get('revision'), String(revision));
}
let server;
beforeEach(() => { server = createServer(); requests.length = 0; sessionStorage.clear(); toast.dismiss(); });
afterEach(async () => { for (const app of [...mounts]) await app.unmount(); server.close(); });


// Each workout request is executed by the real route against migrated in-memory
// SQLite. Only response delivery is controlled; exercise-picker initialization
// remains stubbed because this suite does not exercise the catalog UI.
async function commit(request) { return server.request(request.url, request.options); }
async function deliver(request, response) { await act(async () => { request.resolve(response); await tick(); }); }
async function respond(request) { const response = await commit(request); const status = response.status; await deliver(request, response); return status; }
async function dropAfterCommit(request) { const response = await commit(request); assert.equal(response.status, 200); await reject(request); }
function assertExitWarning() { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); assert.equal(event.defaultPrevented, true); }

test('mounted history: real committed DELETE loses response, exact retry removes stale client history', async () => {
  const w = workout('Synthetic history', 7, true), other = { ...w, id: '33333333-3333-4333-8333-333333333333', name: 'Other history' };
  await loaded([w, other]); await deleteHistory(); await confirm(); const first = request('DELETE'); assertDelete(first, w);
  await dropAfterCommit(first); assert.equal(server.row(w.id), null); assert.ok(button('Synthetic history')); assert.ok(alert());
  await confirm(); const retry = request('DELETE'); assert.equal(retry.url, first.url);
  assert.equal(await respond(retry), 200); assert.equal(alert(), null); assert.equal(button('Synthetic history'), undefined); assert.ok(button('Other history'));
  assert.ok(server.row(other.id)); assert.equal(calls('GET').length, 1); assert.equal(calls('PUT').length, 0);
});

test('mounted active discard: flush edit, lose real deletion response, retry acknowledged revision without saving again', async () => {
  const w = workout(); await loaded([w]); await input(nameInput(), 'Pending before discard'); await discard(); await confirm();
  const save = request('PUT'); assert.equal(calls('DELETE').length, 0); assert.equal(await respond(save), 200);
  assert.equal(server.row(w.id).revision, 3); assert.equal(server.row(w.id).name, 'Pending before discard');
  const first = request('DELETE'); assertDelete(first, w, 3); await dropAfterCommit(first);
  assert.ok(nameInput()); assert.ok(alert()); assert.equal(sessionStorage.getItem(KEY), null);
  await confirm(); const retry = request('DELETE'); assert.equal(retry.url, first.url); assert.equal(await respond(retry), 200);
  assert.equal(nameInput(), null); assert.equal(alert(), null); assert.equal(server.row(w.id), null); assert.equal(calls('PUT').length, 1);
});

test('mounted history replay preserves an unrelated pending active save and recovery envelope', async () => {
  const active = workout(), history = workout('Synthetic history', 7, true);
  await loaded([active, history]); await input(nameInput(), 'Unrelated unsaved draft'); const save = await saveAfterDelay();
  const envelope = sessionStorage.getItem(KEY); assert.ok(envelope); assertExitWarning();
  await deleteHistory(); await confirm(); const first = request('DELETE'); await dropAfterCommit(first);
  await confirm(); const retry = request('DELETE'); assert.equal(retry.url, first.url); assert.equal(await respond(retry), 200);
  assert.equal(sessionStorage.getItem(KEY), envelope); assertExitWarning(); assert.equal(calls('PUT').length, 1); assert.equal(server.row(active.id).name, active.name);
  assert.equal(server.row(history.id), null); await tab('Workout'); assert.equal(nameInput().value, 'Unrelated unsaved draft');
  assert.equal(await respond(save), 200); assert.equal(server.row(active.id).name, 'Unrelated unsaved draft'); assert.equal(sessionStorage.getItem(KEY), null);
});

test('mounted active: edits made after lost delete response stay recoverable and block further deletion', async () => {
  const w = workout(); await loaded([w]); await discard(); await confirm(); await dropAfterCommit(request('DELETE'));
  await click(button('Keep workout', alert())); await input(nameInput(), 'Keep this new local edit'); const save = await saveAfterDelay();
  assert.equal(await respond(save), 409); const envelope = sessionStorage.getItem(KEY); assert.ok(envelope); assert.match(envelope, /Keep this new local edit/); assertExitWarning();
  await discard(); await confirm();
  assert.equal(calls('DELETE').length, 1); assert.equal(calls('PUT').length, 1); assert.equal(server.row(w.id), null);
  assert.equal(sessionStorage.getItem(KEY), envelope); assert.ok(alert()); assert.equal(nameInput().value, 'Keep this new local edit'); assertExitWarning();
});

test('mounted real revision conflict preserves the server edit, client history, and explicit confirmation', async () => {
  const w = workout('Synthetic history', 7, true); await loaded([w]); await deleteHistory();
  const remote = await server.request('/api/workouts', { method: 'PUT', body: JSON.stringify({ ...w, name: 'Newer server history' }) }); assert.equal(remote.status, 200);
  await confirm(); const deletion = request('DELETE'); assert.equal(await respond(deletion), 409);
  assert.ok(alert()); assert.ok(button('Synthetic history')); assert.equal(server.row(w.id).revision, 8); assert.equal(server.row(w.id).name, 'Newer server history');
  assert.equal(calls('DELETE').length, 1); assert.equal(calls('GET').length, 1);
  await click(button('Keep workout', alert())); assert.equal(alert(), null); assert.ok(button('Synthetic history'));
});

test('mounted duplicate clicks stay locked even after server commit until dropped-response recovery completes', async () => {
  const w = workout(); await loaded([w]); await discard(); const action = button('Delete workout', alert());
  await act(async () => { action.click(); action.click(); await tick(); }); const first = request('DELETE');
  const response = await commit(first); assert.equal(response.status, 200); assert.equal(server.row(w.id), null);
  await click(button('Deleting…', alert())); await click(button('Keep workout', alert())); assert.ok(alert()); assert.equal(calls('DELETE').length, 1);
  await reject(first); const retryAction = button('Delete workout', alert());
  await act(async () => { retryAction.click(); retryAction.click(); await tick(); }); const retry = request('DELETE');
  assert.equal(retry.url, first.url); assert.equal(calls('DELETE').length, 2); assert.equal(await respond(retry), 200); assert.equal(alert(), null);
});

test('mounted late actual deletion response cannot clear a remounted unrelated draft', async () => {
  const active = workout(), history = workout('Synthetic history', 7, true); const old = await loaded([active, history]);
  await deleteHistory(); await confirm(); const deletion = request('DELETE'); const lateResponse = await commit(deletion);
  assert.equal(lateResponse.status, 200); assert.equal(server.row(history.id), null); await old.unmount();
  await loaded([], false); await input(nameInput(), 'Newest remounted edit'); const envelope = sessionStorage.getItem(KEY);
  await deliver(deletion, lateResponse);
  assert.equal(nameInput().value, 'Newest remounted edit'); assert.equal(sessionStorage.getItem(KEY), envelope); assertExitWarning(); assert.ok(server.row(active.id));
  assert.equal(calls('DELETE').length, 1); assert.equal(currentTab(), 'Workout');
});

test('mounted lookup failure after a lost committed deletion stays retryable without clearing early', async t => {
  t.mock.method(console, 'error', () => {});
  const w = workout('Synthetic history', 7, true); await loaded([w]); await deleteHistory(); await confirm(); await dropAfterCommit(request('DELETE'));
  server.beforeQuery = ({ query }) => { if (query.startsWith('SELECT')) throw new Error('Synthetic lookup failure'); };
  await confirm(); const failedRetry = request('DELETE'); assert.equal(await respond(failedRetry), 503);
  assert.ok(alert()); assert.ok(button('Synthetic history')); assert.equal(server.row(w.id), null);
  server.beforeQuery = null; await confirm(); const retry = request('DELETE'); assert.equal(retry.url, failedRetry.url);
  assert.equal(await respond(retry), 200); assert.equal(alert(), null); assert.equal(button('Synthetic history'), undefined);
});

test('mounted creation replay: exact initial retry is rejected while the newer local draft survives remount', async t => {
  t.mock.method(console, 'error', () => {});
  const app = await loaded([]); await click(button('Start a workout'));
  await input(nameInput(), 'First creation'); const first = await saveAfterDelay();
  const original = JSON.parse(first.options.body); assert.equal(original.revision, 0);
  const savedResponse = await commit(first); assert.equal(savedResponse.status, 200);
  const saved = (await savedResponse.json()).workout;
  assert.equal((await server.request(`/api/workouts?id=${saved.id}&revision=${saved.revision}`, { method: 'DELETE' })).status, 200);
  await input(nameInput(), 'Newer local draft must survive'); await reject(first);
  const before = sessionStorage.getItem(KEY); assert.ok(before); assertExitWarning();
  await click(button('Retry')); const replay = request('PUT'); assert.equal(replay.options.body, first.options.body);
  assert.equal(await respond(replay), 409); assert.equal(server.row(saved.id), null);
  assert.equal(nameInput().value, 'Newer local draft must survive');
  const afterConflict = sessionStorage.getItem(KEY); assert.deepEqual(JSON.parse(afterConflict).draft, JSON.parse(before).draft);
  assert.equal(JSON.parse(afterConflict).outstanding, null); assertExitWarning();
  assert.match(document.body.textContent, /This workout was deleted/); assert.ok(button('Export edits'));
  assert.deepEqual(JSON.parse(before).outstanding, original);
  await app.unmount(); await loaded([], false);
  assert.equal(nameInput().value, 'Newer local draft must survive');
  const recoveredReplay = await saveAfterDelay(); assert.equal(JSON.parse(recoveredReplay.options.body).name, 'Newer local draft must survive');
  assert.equal(JSON.parse(recoveredReplay.options.body).revision, 0);
  assert.equal(await respond(recoveredReplay), 409); assert.equal(server.row(saved.id), null);
  assert.equal(sessionStorage.getItem(KEY), afterConflict); assertExitWarning();
});

test('mounted creation retirement conflict exports the unsaved draft without claiming deletion metadata is backed up', async t => {
  t.mock.method(console, 'error', () => {});
  await loaded([]); await click(button('Start a workout')); await input(nameInput(), 'Export this retained draft');
  const first = await saveAfterDelay();
  const response = await commit(first); const saved = (await response.json()).workout;
  await server.request(`/api/workouts?id=${saved.id}&revision=${saved.revision}`, { method: 'DELETE' }); await reject(first);
  await click(button('Retry')); assert.equal(await respond(request('PUT')), 409);
  let blob; const oldCreate = URL.createObjectURL, oldRevoke = URL.revokeObjectURL;
  URL.createObjectURL = value => { blob = value; return 'blob:synthetic-export'; }; URL.revokeObjectURL = () => {};
  t.mock.method(dom.window.HTMLAnchorElement.prototype, 'click', () => {});
  try {
    const before = sessionStorage.getItem(KEY); await click(button('Export edits'));
    const exported = JSON.parse(await blob.text());
    assert.equal(exported.unsavedDraft.name, 'Export this retained draft'); assert.equal(exported.unacknowledgedRequest, null); // 409 definitively rejected the outstanding request.
    assert.equal(exported.schemaVersion, 1); assert.equal(Object.hasOwn(exported, 'retiredWorkoutIds'), false);
    assert.equal(sessionStorage.getItem(KEY), before); assert.equal(server.row(saved.id), null); assertExitWarning();
  } finally { URL.createObjectURL = oldCreate; URL.revokeObjectURL = oldRevoke; }
});
