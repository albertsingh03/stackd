import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createServer, ownerOf, DEFAULT_USER, workout } from './support/workouts-server.mjs';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost', pretendToBeVisual: true });
for (const key of ['window', 'self', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLFormElement', 'HTMLSelectElement', 'Element', 'Node', 'NodeFilter', 'DocumentFragment', 'MutationObserver', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'sessionStorage', 'localStorage', 'getComputedStyle']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'getComputedStyle' ? dom.window[key].bind(dom.window) : dom.window[key] });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);
globalThis.cancelAnimationFrame = clearTimeout;
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
HTMLElement.prototype.scrollIntoView = function () {};
const { createRoot } = await import('react-dom/client');
const { default: WorkoutApp } = await import('../components/workout-app.tsx');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const pointer = (el, type) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 120, clientY: 240 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  el.dispatchEvent(event);
};

test('holding Add set cannot activate card sorting; tapping adds a row and the header still sorts', async () => {
  const server = createServer(), originalFetch = globalThis.fetch, root = createRoot(document.getElementById('root'));
  const active = { ...workout('Synthetic gestures'), startedAt: new Date().toISOString() };
  const names = ['Cable row', 'Lat pulldown'];
  active.exercises = names.map(name => ({
    id: crypto.randomUUID(), name, sets: [15, 20, 25].map(weight => ({ id: crypto.randomUUID(), weight: String(weight), reps: '5', done: true })),
  }));
  active.timer = { elapsedMs: 0, runningSince: active.startedAt, lastActivityAt: active.startedAt };
  for (const name of names) server.sql.prepare('INSERT INTO exercise_catalog (id,name,normalized_key,owner_id) VALUES (?,?,?,?)')
    .run(crypto.randomUUID(), name, name.toLowerCase().replaceAll(' ', ''), ownerOf(DEFAULT_USER));
  server.seed(active);
  globalThis.fetch = (url, init) => server.request(String(url), init);
  try {
    await act(async () => { root.render(React.createElement(WorkoutApp)); await sleep(20); });
    const card = document.querySelector('article[aria-label="Cable row"]');
    assert.ok(card);
    const add = card.querySelector('button.add-set');
    await act(async () => { pointer(add, 'pointerdown'); await sleep(390); });
    assert.equal(document.body.classList.contains('sorting'), false);
    await act(async () => { pointer(add, 'pointerup'); add.click(); });
    assert.equal(card.querySelectorAll('.set-row').length, 4);
    assert.deepEqual([...card.querySelectorAll('input[aria-label$="weight in kg"]')].map(i => i.value), ['15', '20', '25', '']);
    await act(async () => { pointer(card.querySelector('h2'), 'pointerdown'); await sleep(380); });
    assert.equal(document.body.classList.contains('sorting'), true);
    await act(async () => { pointer(window, 'pointercancel'); await sleep(200); });
    assert.equal(document.body.classList.contains('sorting'), false);
    assert.deepEqual([...document.querySelectorAll('article.compact-exercise-card')].map(e => e.getAttribute('aria-label')), names);
  } catch (error) {
    if (error instanceof AggregateError) throw error.errors[0];
    throw error;
  } finally {
    // Clear a drag even when running this regression against a pre-fix baseline.
    pointer(window, 'pointercancel');
    await act(async () => { root.unmount(); await sleep(200); });
    server.close(); globalThis.fetch = originalFetch; dom.window.close();
  }
});
