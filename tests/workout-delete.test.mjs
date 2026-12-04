import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';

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
async function reject(request, error = new Error('Synthetic transport interruption')) { await act(async () => { request.reject(error); await tick(); }); }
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
function workout(name = 'Synthetic active', revision = 2, completed = false) {
  return { id: completed ? '22222222-2222-4222-8222-222222222222' : '11111111-1111-4111-8111-111111111111', name, startedAt: '2026-11-11T10:00:00.000Z', completedAt: completed ? '2026-11-11T10:01:00.000Z' : null, revision, timer: { elapsedMs: 0, runningSince: null, lastActivityAt: null }, exercises: completed ? [{ id: '44444444-4444-4444-8444-444444444444', name: 'Synthetic press', sets: [{ id: '55555555-5555-4555-8555-555555555555', weight: '20', reps: '5', done: true }] }] : [] };
}
async function loaded(data) { data.forEach(w => workoutSchema.parse(w)); const app = await mount(); await settle(request(), { workouts: data, nextCursor: null }); await settle(request('POST', '/api/exercises'), { exercises: [] }); return app; }
async function discard() { await click(button('Discard session')); assert.ok(alert()); }
async function deleteHistory(name = 'Synthetic history') { await tab('History'); await click(button(name)); await click(button('Delete workout', document.querySelector('[role="dialog"]'))); assert.ok(alert()); }
async function confirm() { await click(button('Delete workout', alert())); }
async function saveAfterDelay() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); }); return request('PUT'); }
async function saveResult(save, revision) { const payload = JSON.parse(save.options.body); await settle(save, { workout: { ...payload, revision } }); }
const recovery = () => JSON.parse(sessionStorage.getItem(KEY));
function assertDelete(request, w, revision = w.revision) {
  const url = new URL(request.url, 'http://localhost');
  assert.equal(url.searchParams.get('id'), w.id); assert.equal(url.searchParams.get('revision'), String(revision));
}
beforeEach(() => { requests.length = 0; sessionStorage.clear(); toast.dismiss(); });
afterEach(async () => { for (const app of [...mounts]) await app.unmount(); });

test('discard requires confirmation; Keep and Escape dismiss without deleting or losing edits', async () => {
  const w = workout(); await loaded([w]); await input(nameInput(), 'Synthetic pending edit');
  const copy = sessionStorage.getItem(KEY);
  await discard(); assert.match(alert().textContent, /Synthetic pending edit/); assert.equal(calls('DELETE').length, 0);
  await click(button('Keep workout', alert())); assert.equal(alert(), null);
  assert.equal(nameInput().value, 'Synthetic pending edit'); assert.equal(sessionStorage.getItem(KEY), copy);
  await discard(); await act(async () => { alert().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await tick(); });
  assert.equal(alert(), null); assert.equal(calls('DELETE').length, 0); assert.equal(sessionStorage.getItem(KEY), copy);
});

test('history cancel retains session; confirmation deletes only the chosen history and preserves another session', async () => {
  const first = workout('Synthetic history', 7, true);
  const other = { ...first, id: '33333333-3333-4333-8333-333333333333', name: 'Other history' };
  await loaded([first, other]); await deleteHistory(); await click(button('Keep workout', alert()));
  assert.equal(calls('DELETE').length, 0); assert.ok(button('Synthetic history')); assert.ok(button('Other history'));
  await deleteHistory(); await confirm(); const deletion = request('DELETE'); assertDelete(deletion, first);
  await settle(deletion, { deleted: true });
  assert.equal(alert(), null); assert.equal(button('Synthetic history'), undefined); assert.ok(button('Other history'));
  assert.equal(currentTab(), 'History');
});

test('same-turn repeated delete clicks issue one request and block cancellation until completion', async () => {
  const w = workout(); await loaded([w]); await discard(); const action = button('Delete workout', alert());
  await act(async () => { action.click(); action.click(); await tick(); });
  assert.equal(calls('DELETE').length, 1); assert.equal(button('Keep workout', alert()).disabled, true); assert.equal(button('Deleting…', alert()).disabled, true);
  await click(button('Keep workout', alert()));
  await act(async () => { alert().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await tick(); });
  assert.ok(alert()); assert.equal(nameInput().disabled, true);
  const deletion = request('DELETE'); assertDelete(deletion, w); await settle(deletion, { deleted: true });
  assert.equal(alert(), null); assert.equal(nameInput(), null); assert.match(document.body.textContent, /Your first set starts here/);
  assert.equal(calls('PUT').length, 0);
});

test('failed delete preserves active session and confirmation, then explicit retry uses the same identity/revision', async () => {
  const w = workout(); await loaded([w]); await discard(); await confirm();
  const deletion = request('DELETE'); await settle(deletion, { error: 'Synthetic delete outage' }, 503);
  assert.ok(alert()); assert.equal(nameInput().value, w.name); assert.equal(nameInput().disabled, false); assert.match(document.body.textContent, /Synthetic delete outage/);
  assert.equal(calls('DELETE').length, 1); await confirm(); const retry = request('DELETE');
  assert.equal(retry.url, deletion.url); await settle(retry, { deleted: true }); assert.equal(nameInput(), null); assert.equal(alert(), null);
});

test('interrupted delete retains its target and unlocks Keep; cancellation permits subsequent edits', async () => {
  const w = workout(); await loaded([w]); await discard(); await confirm(); await reject(request('DELETE'));
  assert.ok(alert()); assert.equal(button('Keep workout', alert()).disabled, false); assert.equal(nameInput().value, w.name);
  await click(button('Keep workout', alert())); await input(nameInput(), 'Edit after cancelled retry');
  assert.equal(recovery().draft.name, 'Edit after cancelled retry'); assert.equal(calls('DELETE').length, 1);
});

test('stale delete revision 409 retains history, never retries automatically, and allows cancellation', async () => {
  const w = workout('Synthetic history', 4, true); await loaded([w]); await deleteHistory(); await confirm();
  const deletion = request('DELETE'); assertDelete(deletion, w);
  await settle(deletion, { error: 'This workout changed elsewhere. Reload before deleting it.' }, 409);
  assert.ok(alert()); assert.ok(button('Synthetic history')); assert.match(document.body.textContent, /Reload before deleting it/);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  assert.equal(calls('DELETE').length, 1); await click(button('Keep workout', alert()));
  await click(button('Synthetic history')); assert.match(document.querySelector('[role="dialog"]').textContent, /Synthetic history/);
});

test('discard immediately flushes pending edits before deleting the acknowledged revision', async () => {
  const w = workout(); await loaded([w]); await input(nameInput(), 'Pending before discard'); await discard(); await confirm();
  assert.equal(calls('DELETE').length, 0); const save = request('PUT'); assert.equal(JSON.parse(save.options.body).name, 'Pending before discard');
  assert.equal(nameInput().disabled, true); await input(nameInput(), 'Attempt while locked');
  assert.equal(recovery().draft.name, 'Pending before discard');
  await saveResult(save, 3); const deletion = request('DELETE'); assertDelete(deletion, w, 3);
  assert.equal(sessionStorage.getItem(KEY), null); await settle(deletion, { deleted: true });
  assert.equal(nameInput(), null); await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); }); assert.equal(calls('PUT').length, 1);
});

test('discard waits for in-flight save and newer edit, then deletes only the final acknowledged revision', async () => {
  const w = workout(); await loaded([w]); await input(nameInput(), 'First pending'); const first = await saveAfterDelay();
  await input(nameInput(), 'Newer pending'); await discard(); await confirm(); assert.equal(calls('DELETE').length, 0);
  await saveResult(first, 3); const second = request('PUT'); assert.equal(JSON.parse(second.options.body).name, 'Newer pending'); assert.equal(JSON.parse(second.options.body).revision, 3);
  assert.equal(calls('DELETE').length, 0); await saveResult(second, 4); const deletion = request('DELETE'); assertDelete(deletion, w, 4);
  await settle(deletion, { deleted: true }); assert.equal(sessionStorage.getItem(KEY), null); assert.equal(nameInput(), null);
});

test('failed pre-delete save issues no DELETE and retry replays the identical outstanding edit first', async () => {
  const w = workout(); await loaded([w]); await input(nameInput(), 'Recoverable before discard'); await discard(); await confirm();
  const first = request('PUT'); await settle(first, { error: 'Synthetic save outage' }, 503);
  assert.equal(calls('DELETE').length, 0); assert.ok(alert()); assert.equal(recovery().draft.name, 'Recoverable before discard');
  await confirm(); const retry = request('PUT'); assert.equal(retry.options.body, first.options.body);
  await saveResult(retry, 3); const deletion = request('DELETE'); assertDelete(deletion, w, 3);
  await settle(deletion, { deleted: true }); assert.equal(nameInput(), null); assert.equal(sessionStorage.getItem(KEY), null);
});

test('save conflict blocks discard and further save/delete attempts while retaining recovery', async () => {
  await loaded([workout()]); await input(nameInput(), 'Conflicted discard'); await discard(); await confirm();
  await settle(request('PUT'), { error: 'Synthetic revision conflict' }, 409);
  await confirm(); assert.equal(calls('PUT').length, 1); assert.equal(calls('DELETE').length, 0);
  assert.equal(recovery().draft.name, 'Conflicted discard'); assert.ok(alert());
  await click(button('Keep workout', alert())); assert.equal(nameInput().value, 'Conflicted discard');
  const warning = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(warning); assert.equal(warning.defaultPrevented, true);
});

test('history deletion does not discard an unrelated pending active save or change a newer selected tab', async () => {
  const active = workout(); const history = workout('Synthetic history', 7, true);
  await loaded([active, history]); await input(nameInput(), 'Keep this active edit'); await deleteHistory(); await confirm();
  const deletion = request('DELETE'); assertDelete(deletion, history);
  // Programmatic tab events intentionally exercise state races behind the modal;
  // this is not a claim that a real user's pointer can cross the modal overlay.
  await tab('Progress'); assert.equal(currentTab(), 'Progress');
  await settle(deletion, { deleted: true }); assert.equal(currentTab(), 'Progress');
  assert.equal(recovery().draft.name, 'Keep this active edit');
  const save = await saveAfterDelay(); await saveResult(save, 3);
  await tab('Workout'); assert.equal(nameInput().value, 'Keep this active edit'); assert.equal(nameInput().disabled, false);
  await tab('History'); assert.equal(button('Synthetic history'), undefined); assert.equal(sessionStorage.getItem(KEY), null);
});

test('unmount while waiting for pre-delete save preserves exact recovery and never starts DELETE after late success', async () => {
  const w = workout(); const app = await loaded([w]); await input(nameInput(), 'Unmount before discard save'); await discard(); await confirm();
  const save = request('PUT'); const copy = sessionStorage.getItem(KEY); await app.unmount();
  assert.equal(save.options.signal.aborted, true); await saveResult(save, 3);
  assert.equal(calls('DELETE').length, 0); assert.equal(sessionStorage.getItem(KEY), copy);
  await loaded([w]); assert.equal(nameInput().value, 'Unmount before discard save'); const retry = await saveAfterDelay();
  assert.equal(retry.options.body, save.options.body); await saveResult(retry, 3); assert.equal(sessionStorage.getItem(KEY), null);
});

test('late successful DELETE after unmount cannot erase a remounted session, its edits, or its confirmation', async () => {
  const old = workout('Old session', 2); const app = await loaded([old]); await discard(); await confirm(); const deletion = request('DELETE');
  await app.unmount(); assert.equal(deletion.options.signal.aborted, true);
  const current = { ...workout('New session', 5), id: '33333333-3333-4333-8333-333333333333' };
  await loaded([current]); await input(nameInput(), 'Newer recovery'); await discard(); const copy = sessionStorage.getItem(KEY);
  const toastCount = toast.getHistory().length;
  await settle(deletion, { deleted: true }); assert.equal(nameInput().value, 'Newer recovery'); assert.match(alert().textContent, /Newer recovery/); assert.equal(sessionStorage.getItem(KEY), copy);
  assert.equal(toast.getHistory().length, toastCount);
});

test('late failed DELETE after unmount cannot show an obsolete error or lock a remounted session', async () => {
  const app = await loaded([workout()]); await discard(); await confirm(); const deletion = request('DELETE'); await app.unmount();
  const current = { ...workout('New session'), id: '33333333-3333-4333-8333-333333333333' };
  await loaded([current]); await settle(deletion, { error: 'Obsolete deletion failure' }, 503);
  assert.equal(nameInput().value, 'New session'); assert.equal(nameInput().disabled, false); assert.doesNotMatch(document.body.textContent, /Obsolete deletion failure/);
  await input(nameInput(), 'Still editable'); assert.equal(recovery().draft.name, 'Still editable');
});
