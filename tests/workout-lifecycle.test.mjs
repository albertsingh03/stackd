import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const key of ['window', 'self', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Element', 'Node', 'NodeFilter', 'MutationObserver', 'Event', 'MouseEvent', 'CustomEvent', 'getComputedStyle', 'sessionStorage']) {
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
const { useRequestScope } = await import('../lib/use-request-scope.ts');
const fixtureReferences=await import('./support/owner-reference-fixtures.mjs');
const KEY = 'stackd.unsaved-workout.v1';
const realNow = Date.now;
Date.now = () => Date.parse('2026-11-11T10:05:00.000Z');
after(() => { Date.now = realNow; dom.window.close(); });
const pending = [];
globalThis.fetch = (url, options = {}) => new Promise((resolve, reject) => pending.push({ url, options, resolve, reject }));
const response = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
async function settle(request, body, status = 200) { await act(async () => { request.resolve(response(body, status)); await tick(); }); }
function request(method = 'GET', url = '/api/workouts') { const result = pending.find(r => !r.used && r.url === url && (r.options.method || 'GET') === method); assert.ok(result, `Missing ${method} ${url}`); result.used = true; return result; }
async function mount(component = React.createElement(WorkoutApp)) {
  const container = document.createElement('div'); document.body.append(container);
  const root = createRoot(container);
  await act(async () => { root.render(component); await tick(); });
  return { container, root, async unmount() { await act(async () => root.unmount()); container.remove(); } };
}
async function click(element) { assert.ok(element); await act(async () => { element.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick(); }); }
async function input(element, value) { assert.ok(element); await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, value); element.dispatchEvent(new Event('input', { bubbles: true })); await tick(); }); }
function button(text) { return [...document.querySelectorAll('button')].find(b => b.textContent.includes(text)); }
function workout(name = 'Synthetic recovery', revision = 0) { return { id: '11111111-1111-4111-8111-111111111111', name, startedAt: '2026-11-11T10:00:00.000Z', completedAt: null, revision, timer: { elapsedMs: 0, runningSince: null, lastActivityAt: null }, exercises: [] }; }
async function loaded(data = []) { const app = await mount(); await settle(request(), { workouts: data, nextCursor: null }); await settle(request('POST', '/api/exercises'), { exercises: [] }); return app; }
function reset() { pending.length = 0; sessionStorage.clear(); }

test('React request scope: a newer request and unmount invalidate earlier completions even when fetch ignores abort', async () => {
  reset(); let begin;
  function Probe() { begin = useRequestScope(); return null; }
  const app = await mount(React.createElement(React.StrictMode, null, React.createElement(Probe)));
  const first = begin(); const second = begin();
  assert.equal(first.signal.aborted, true); assert.equal(first.isCurrent(), false); assert.equal(second.isCurrent(), true);
  await app.unmount(); assert.equal(second.signal.aborted, true); assert.equal(second.isCurrent(), false);
});

test('StrictMode ignores obsolete initial loads and keeps newest workout state', async () => {
  reset(); const app = await mount(React.createElement(React.StrictMode, null, React.createElement(WorkoutApp)));
  const old = request(); const current = request();
  assert.equal(old.options.signal.aborted, true);
  await settle(current, { workouts: [workout('Current')], nextCursor: null });
  await settle(old, { workouts: [workout('Obsolete')], nextCursor: null });
  assert.equal(document.querySelector('[aria-label="Workout name"]').value, 'Current');
  await app.unmount();
});

test('failed load retry shows loading, then recovers the log', async () => {
  reset(); const app = await mount(); await settle(request(), {}, 503);
  assert.match(document.body.textContent, /Unable to load your log/);
  await click(button('Retry')); assert.match(document.body.textContent, /Loading your training log/);
  await settle(request(), { workouts: [], nextCursor: null });
  assert.match(document.body.textContent, /Your first set starts here/);
  await app.unmount();
});

test('start and name edits remain recoverable when autosave is cancelled by unmount', async () => {
  reset(); const app = await loaded();
  await click(button('Start a workout'));
  const name = document.querySelector('[aria-label="Workout name"]');
  assert.ok(name); await input(name, 'Synthetic local edit');
  assert.equal(JSON.parse(sessionStorage.getItem(KEY)).draft.name, 'Synthetic local edit');
  await app.unmount();
  await new Promise(resolve => setTimeout(resolve, 550));
  assert.equal(pending.filter(r => r.options.method === 'PUT').length, 0);
  const recovered = await loaded();
  assert.equal(document.querySelector('[aria-label="Workout name"]').value, 'Synthetic local edit');
  await recovered.unmount();
});

test('unacknowledged save survives unmount and is replayed exactly before newer edits', async () => {
  reset(); const app = await loaded([workout()]);
  await input(document.querySelector('[aria-label="Workout name"]'), 'First edit');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  const save = request('PUT'); const firstPayload = JSON.parse(save.options.body);
  await input(document.querySelector('[aria-label="Workout name"]'), 'Newer edit');
  await app.unmount(); assert.equal(save.options.signal.aborted, true);
  await settle(save, { workout: { ...firstPayload, revision: 1 } });
  let envelope = JSON.parse(sessionStorage.getItem(KEY));
  assert.equal(envelope.draft.name, 'Newer edit'); assert.deepEqual(envelope.outstanding, firstPayload);
  const recovered = await loaded([workout()]);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  const retry = request('PUT'); assert.equal(retry.options.body, save.options.body);
  await settle(retry, { workout: { ...firstPayload, revision: 1 } });
  const newer = request('PUT'); const newerPayload = JSON.parse(newer.options.body);
  assert.equal(newerPayload.name, 'Newer edit'); assert.equal(newerPayload.revision, 1);
  await settle(newer, { workout: { ...newerPayload, revision: 2 } });
  assert.equal(sessionStorage.getItem(KEY), null); assert.match(document.body.textContent, /All changes saved/);
  await recovered.unmount();
});

test('failed save keeps recovery and explicit retry reuses the identical outstanding payload', async () => {
  reset(); const app = await loaded([workout()]);
  await input(document.querySelector('[aria-label="Workout name"]'), 'Offline edit');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  const save = request('PUT'); await settle(save, { error: 'Synthetic outage' }, 503);
  assert.match(document.body.textContent, /Changes not saved yet/); assert.ok(sessionStorage.getItem(KEY));
  await click(button('Retry')); const retry = request('PUT'); assert.equal(retry.options.body, save.options.body);
  await settle(retry, { workout: { ...JSON.parse(retry.options.body), revision: 1 } });
  assert.equal(sessionStorage.getItem(KEY), null); await app.unmount();
});

test('late load after unmount cannot replace a recovery copy', async () => {
  reset(); const app = await mount(); const load = request(); await app.unmount();
  sessionStorage.setItem(KEY, 'keep this synthetic recovery');
  await settle(load, { workouts: [workout()], nextCursor: null });
  assert.equal(sessionStorage.getItem(KEY), 'keep this synthetic recovery'); assert.equal(load.options.signal.aborted, true);
});

test('catalog retry succeeds and creation completion preserves edits made while waiting', async () => {
  reset(); const app = await mount();
  await settle(request(), { workouts: [workout()], nextCursor: null });
  await settle(request('POST', '/api/exercises'), { error: 'Synthetic catalog outage' }, 503);
  await click(button('Add exercise')); await click(button('Retry'));
  await settle(request('POST', '/api/exercises'), { exercises: [] });
  await input(document.querySelector('[aria-label="Search exercises"]'), 'Synthetic press');
  await click(button('Create “')); const create = request('POST', '/api/exercises');
  await input(document.querySelector('[aria-label="Workout name"]'), 'Edited during creation');
  await settle(create, { exercise: { id: 'press', name: 'Synthetic press' } });
  const local = JSON.parse(sessionStorage.getItem(KEY)).draft;
  assert.equal(local.name, 'Edited during creation'); assert.equal(local.exercises[0].name, 'Synthetic press');
  await app.unmount();
});

test('catalog creation resolving after unmount leaves recovery unchanged', async () => {
  reset(); const app = await loaded([workout()]); await click(button('Add exercise'));
  await input(document.querySelector('[aria-label="Search exercises"]'), 'Synthetic press');
  await click(button('Create “')); const create = request('POST', '/api/exercises');
  await app.unmount(); sessionStorage.setItem(KEY, 'new synthetic recovery');
  await settle(create, { exercise: { id: 'press', name: 'Synthetic press' } });
  assert.equal(sessionStorage.getItem(KEY), 'new synthetic recovery'); assert.equal(create.options.signal.aborted, true);
});

test('conflict blocks retry writes while retaining local edits and an unload warning', async () => {
  reset(); const app = await loaded([workout()]);
  await input(document.querySelector('[aria-label="Workout name"]'), 'Conflicted edit');
  const warning = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(warning); assert.equal(warning.defaultPrevented, true);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  await settle(request('PUT'), { error: 'Synthetic revision conflict' }, 409);
  await click(button('Retry')); assert.equal(pending.filter(r => r.options.method === 'PUT').length, 1);
  assert.equal(JSON.parse(sessionStorage.getItem(KEY)).draft.name, 'Conflicted edit');
  await app.unmount(); const after = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(after); assert.equal(after.defaultPrevented, false);
});

test('repeated finish clicks create one save; failed finish retains the session and retries safely', async () => {
  reset(); const w = workout(); w.exercises = [{ id: '22222222-2222-4222-8222-222222222222', name: 'Synthetic press', sets: [{ id: '33333333-3333-4333-8333-333333333333', weight: '20', reps: '5', done: true }] }];
  const app = await loaded([w]); await click(button('Finish'));
  const finish = button('Finish & save');
  await act(async () => { finish.click(); finish.click(); await tick(); });
  assert.equal(pending.filter(r => r.options.method === 'PUT').length, 1);
  const save = request('PUT'); const payload = JSON.parse(save.options.body);
  assert.equal(payload.completedAt, '2026-11-11T10:05:00.000Z');
  await settle(save, { error: 'Synthetic failed finish' }, 503);
  assert.ok(document.querySelector('[aria-label="Workout name"]'));
  assert.ok(sessionStorage.getItem(KEY));
  await click(button('Finish & save')); const retry = request('PUT'); assert.equal(retry.options.body, save.options.body);
  await settle(retry, { workout: { ...payload, revision: 1 } });
  assert.equal(sessionStorage.getItem(KEY), null);
  assert.equal(document.querySelector('[aria-label="Workout name"]'), null);
  assert.match(document.body.textContent, /Workout history/); await app.unmount();
});

test('mounted template picker inserts exactly three unique names and begins empty live-layout session', async () => {
  reset(); const app = await loaded();
  try {
    const select = document.querySelector('select[aria-label="Workout template"]');
    assert.deepEqual([...select.options].map(o=>o.textContent),['Blank workout','Chest / Side Delts / Biceps','Legs','Back / Rear & Side Delts / Triceps']);
    await act(async () => { select.value='back-rear-side-delts-triceps';select.dispatchEvent(new Event('change',{bubbles:true})); });
    await click(button('Start a workout'));
    const name=document.querySelector('[aria-label="Workout name"]').value;
    assert.equal(name,'Back / Rear & Side Delts / Triceps');
    const draft=JSON.parse(sessionStorage.getItem(KEY)).draft;
    assert.equal(draft.name,name);assert.deepEqual(draft.exercises,[]);assert.equal(draft.completedAt,null);
    assert.equal(document.querySelectorAll('.exercise-card').length,0);
  } finally { await app.unmount(); }
});


function stage6Context(width=1280) {
  Object.defineProperty(dom.window, 'innerWidth', { configurable:true, value:width });
  Object.defineProperties(globalThis, {
    location: { configurable: true, value: { hostname: 'stackd.unit.test', port: '' } },
    localStorage: { configurable: true, value: dom.window.localStorage },
  });
  fixtureReferences.seedSyntheticReferences(localStorage);
}
const catalogFixture = [
  { id:'test-cable-fly', name:'Cable fly', normalized_key:'cable fly' },
  { id:'test-leg-press', name:'Leg press', normalized_key:'leg press' },
  { id:'test-barbell-press', name:'Bench press (barbell)',normalized_key:'barbell bench press' },
  { id:'test-triceps',name:'Triceps pushdown',normalized_key:'pushdown triceps' },
];
const curr = () => JSON.parse(sessionStorage.getItem(KEY)).draft;
const dialog = () => document.querySelector('.machine-compact-menu');
const inline = () => document.querySelector('.machine-inline-add');
const choices = () => [...dialog().querySelectorAll('.machine-choice-row')];
const names = () => choices().map(e=>e.querySelector('span').textContent);
const menuButton = (label) => choices().find(e=>e.querySelector('span').textContent===label);
const capture = (name, markup) => { if(process.env.STACKD_CAPTURE_DIR)writeFileSync(join(process.env.STACKD_CAPTURE_DIR,name+'.html'),markup); };
async function escapeMenu() {
 await act(async()=>{document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await tick();});
 assert.equal(dialog(),null);
}
const card = (name) => [...document.querySelectorAll('.exercise-card')].find(e => e.querySelector('h2')?.textContent === name);
const query = (name,parent=document) => parent.querySelector(`[aria-label="${name}"]`);
const pickItem = id => click(document.querySelector(`[cmdk-item][data-value="${id}"]`));
const exactButton = (label,parent=document) => [...parent.querySelectorAll('button')].find(e => e.textContent.trim() === label);
async function chooseNative(element,value) {
  assert.ok(element);
  await act(async () => { element.value = value; element.dispatchEvent(new Event('change',{bubbles:true})); await tick(); });
}

test('compact menu on desktop keeps movement-only picker, optional name-only setup, and notes/photo management behind one disclosure', async () => {
  reset(); stage6Context();
  let app;
  try {
    app = await mount();
    await settle(request(),{workouts:[],nextCursor:null});
    await settle(request('POST','/api/exercises'),{exercises:catalogFixture});
    await click(button('Start a workout'));
    assert.doesNotMatch(document.querySelector('.exercise-dialog').textContent,/Machine/);
    await pickItem('test-leg-press');
    assert.equal(curr().exercises[0].machineId,undefined);
    assert.ok(query('Leg press set 1 weight in kg'));
    assert.ok(query('Leg press machine',card('Leg press')));
    await click(query('Leg press machine'));
    assert.deepEqual(names(),['No machine','Add a machine']);
    assert.doesNotMatch(dialog().textContent,/Left Stack|Right Stack/);
    const existingCard=card('Leg press'), existingWeight=query('Leg press set 1 weight in kg',existingCard);
    await click(exactButton('Add a machine',dialog()));
    assert.equal(dialog(),null);assert.equal(document.querySelector('[role="dialog"]'),null);
    assert.equal(inline().closest('.exercise-card'),existingCard);
    assert.equal(query('Leg press set 1 weight in kg',existingCard),existingWeight);
    assert.ok(exactButton('Add set',existingCard));
    assert.equal(inline().querySelector('details').open,false);
    assert.equal(inline().querySelector('input').getAttribute('placeholder'),'e.g. Left Stack');
    capture('desktop-inline-add',existingCard.outerHTML);
    await input(inline().querySelector('input'),'Station 7');
    await click(exactButton('Save',inline()));
    assert.equal(inline(),null);

    const leg = curr().exercises[0];
    assert.equal(leg.setup,'Station 7'); assert.equal(leg.catalogId,'test-leg-press'); assert.ok(leg.machineId);
    assert.equal(dialog(),null);
    assert.equal(query('Leg press machine: Station 7',card('Leg press')).textContent,'Station 7');
    await click(query('Leg press machine: Station 7'));
    assert.equal(dialog().querySelector('textarea, img, input[type=file]'),null);
    await click(exactButton('Notes & machine details',dialog()));
    const textarea=dialog().querySelector('textarea');assert.ok(textarea);
    await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value').set.call(textarea,'Synthetic foot position');textarea.dispatchEvent(new Event('input',{bubbles:true}));await tick();});
    await click(exactButton('Save note',dialog()));
    assert.equal((await import('../lib/private-training-reference.ts')).readNote(localStorage,'test-leg-press'),'Synthetic foot position');
    const {savePhoto,readPhoto}=await import('../lib/private-training-reference.ts');
    const fake='data:image/jpeg;base64,'+readFileSync(new URL('../../synthetic-machine-photo.jpg',import.meta.url),'base64');
    await act(async()=>{savePhoto(localStorage,leg.machineId,{thumb:fake,full:fake});await tick();});
    await click(exactButton('Reference photo',dialog()));
    assert.equal(dialog().querySelector('img').getAttribute('src'),fake);
    await click(exactButton('Enlarge photo',dialog()));
    assert.ok(dialog().querySelector('.photo-full'));
    await click(exactButton('Remove photo',dialog()));
    assert.equal(readPhoto(localStorage,leg.machineId),undefined);
    assert.equal(curr().exercises[0].machineId,leg.machineId);
    capture('desktop-open-disclosure',dialog().outerHTML);
    await escapeMenu();
    await click(query('Leg press machine: Station 7'));
    await click(exactButton('Add a machine',dialog()));
    await input(inline().querySelector('input'),'Unsaved second machine');
    const beforeCancelled=JSON.stringify(curr().exercises[0]);
    const {readMachines}=await import('../lib/private-training-reference.ts');
    const beforeProfiles=readMachines(localStorage).length;
    await click(exactButton('Cancel',inline()));
    assert.equal(inline(),null);
    assert.equal(readMachines(localStorage).length,beforeProfiles);
    assert.equal(JSON.stringify(curr().exercises[0]),beforeCancelled);
    assert.equal(query('Leg press machine: Station 7',card('Leg press')).textContent,'Station 7');
    await click(exactButton('Add exercise'));
    assert.doesNotMatch(document.querySelector('.exercise-dialog').textContent,/Machine/);
    await input(query('Search exercises'),'Demo lever lift');
    await click(button('Create “Demo lever lift” & add'));
    const create=request('POST','/api/exercises');
    await settle(create,{exercise:{id:'custom-lever-id',name:'Demo Lever Lift',normalized_key:'demo lever lift'}});
    assert.equal(curr().exercises[1].catalogId, 'custom-lever-id');
    assert.equal(curr().exercises[1].machineId,undefined);
    await click(query('Demo Lever Lift machine'));
    assert.deepEqual(names(),['No machine','Add a machine']);
    assert.doesNotMatch(dialog().textContent,/Station 7/);
    await click(exactButton('Add a machine',dialog()));
    assert.equal(inline().closest('.exercise-card'),card('Demo Lever Lift'));
    const more=inline().querySelector('details');assert.equal(more.open,false);more.open=true;
    await chooseNative(query('Reusable machine profiles',inline()),leg.machineId);
    await click(exactButton('Link and use',inline()));
    assert.equal(inline(),null);
    assert.equal(curr().exercises[1].machineId,leg.machineId);
    assert.ok(query('Demo Lever Lift machine: Station 7',card('Demo Lever Lift')));assert.equal(dialog(),null);
  } finally {
    if (app) await app.unmount(); localStorage.clear(); delete globalThis.localStorage; delete globalThis.location;
  }
});

test('compact menu at 390px offers last used first in one list, closes on tap and persists only future-set switches', async () => {
  reset(); stage6Context(390);
  const { demoCableA, demoCableB } = fixtureReferences;
  const { createServer } = await import('./support/workouts-server.mjs');
  const server=createServer();
  function historic(day,machine,setup,weight,reps) {
    return { ...workout('Synthetic earlier',0), id:crypto.randomUUID(), startedAt:`2026-11-${day}T09:00:00.000Z`, completedAt:`2026-11-${day}T09:10:00.000Z`, exercises:[{id:crypto.randomUUID(),name:'Cable fly',catalogId:'test-cable-fly',...(machine?{machineId:machine,setup}:{}),sets:[{id:crypto.randomUUID(),weight,reps,done:true}]}]};
  }
  const stored = [historic('05',demoCableB,'Sample Gym / Right Stack','25','8'),historic('06',demoCableA,'Sample Gym / Left Stack','12.25','12'),historic('07',undefined,undefined,'99','3')];
  const put = value => server.request('/api/workouts',{method:'PUT',body:JSON.stringify(value)});
  const read = async () => (await (await server.request()).json()).workouts;
  let app;
  async function mountRealRows() {
    const a=await mount();
    await settle(request(), {workouts:await read(),nextCursor:null});
    await settle(request('POST','/api/exercises'),{exercises:catalogFixture});
    return a;
  }
  try {
    for(const c of catalogFixture) server.sql.prepare('INSERT INTO exercise_catalog VALUES (?,?,?)').run(c.id,c.name,c.normalized_key);
    for(const row of stored) assert.equal((await put(row)).status,200);
    const before=stored.map(w=>server.row(w.id));
    app=await mountRealRows();
    await click(button('Start a workout'));
    await pickItem('test-cable-fly');
    assert.ok(card('Cable fly'));
    assert.equal(curr().exercises[0].machineId,demoCableA);
    assert.equal(curr().exercises[0].machineDefault,true);
    assert.equal(card('Cable fly').querySelector('.previous-set').textContent,'12.25 × 12');
    await click(query('Cable fly machine: Left Stack'));
    assert.deepEqual(names(),['Sample Gym / Left Stack','Sample Gym / Right Stack','No machine','Add a machine']);
    assert.equal(choices()[0].querySelector('small').textContent,'Last used');
    assert.equal(choices()[0].getAttribute('aria-pressed'),'true');
    assert.equal(dialog().querySelector('select, textarea, img, input[type=file]'),null);
    assert.equal(exactButton('Done',dialog()),undefined);
    assert.equal(dialog().querySelectorAll('.machine-secondary-toggle').length,1);
    assert.equal(dom.window.innerWidth,390);
    const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8').split('/* Small anchored picker')[1];
    assert.match(css,/width:min\(19rem,calc\(100vw - 24px\)\)/);
    assert.match(css,/@media\(max-width:540px\)[\s\S]*?machine-choice-row \{ min-height:44px; \}/);
    capture('mobile-open-menu',dialog().outerHTML);
    await click(exactButton('Add a machine',dialog()));
    assert.equal(dialog(),null);
    assert.equal(inline().closest('.exercise-card'),card('Cable fly'));
    assert.ok(query('Cable fly set 1 weight in kg',card('Cable fly')));
    assert.equal(inline().querySelector('details').open,false);
    capture('mobile-inline-add',card('Cable fly').outerHTML);
    await click(exactButton('Cancel',inline()));
    assert.equal(curr().exercises[0].machineId,demoCableA);
    await click(query('Cable fly machine: Left Stack'));

    await click(choices()[0]);
    assert.equal(dialog(),null);
    assert.equal(curr().exercises[0].machineId,demoCableA);
    assert.equal(card('Cable fly').querySelector('.previous-set').textContent,'12.25 × 12');
    assert.equal(query('Cable fly set 1 weight in kg').value,'');
    await click(query('Cable fly machine: Left Stack'));
    await click(menuButton('No machine'));
    assert.equal(dialog(),null);
    assert.equal(curr().exercises[0].machineId,undefined);
    assert.equal(card('Cable fly').querySelector('.previous-set').textContent,'—');
    await click(query('Cable fly machine'));
    await click(menuButton('Sample Gym / Left Stack'));
    await input(query('Cable fly set 1 weight in kg'),'19.00');
    await click(query('Cable fly machine: Left Stack'));
    assert.equal(menuButton('Sample Gym / Right Stack').disabled,true);
    assert.match(dialog().textContent,/Finish or clear the partial set/);
    await escapeMenu();
    await input(query('Cable fly set 1 reps'),'11');
    const old=JSON.parse(JSON.stringify(curr().exercises[0]));
    await click(query('Cable fly machine: Left Stack'));
    await click(menuButton('Sample Gym / Right Stack'));
    assert.equal(dialog(),null);
    assert.deepEqual(curr().exercises[0],old);
    const former=()=>[...document.querySelectorAll('.exercise-card')].find(e=>e.textContent.includes('Left Stack · Earlier sets'));
    const current=()=>query('Cable fly machine: Right Stack').closest('.exercise-card');
    assert.ok(query('Cable fly set 1 weight in kg',former()).disabled);
    const next=current();
    assert.equal(next.querySelector('.previous-set').textContent,'25 × 8');
    assert.equal(query('Cable fly set 1 weight in kg',next).value,'');
    await input(query('Cable fly set 1 weight in kg',next),'31.00');
    await input(query('Cable fly set 1 reps',next),'7');
    const payload=curr();
    assert.equal((await put(payload)).status,200);
    await app.unmount(); app=undefined;
    reset();
    app=await mountRealRows();
    assert.equal(query('Cable fly set 1 weight in kg',former()).value,'19.00');
    assert.equal(query('Cable fly set 1 weight in kg',current()).value,'31.00');
    assert.ok(query('Cable fly set 1 weight in kg',former()).disabled);
    assert.deepEqual(stored.map(w=>server.row(w.id)),before);
  } finally {
    if(app) await app.unmount(); server.close(); localStorage.clear(); delete globalThis.localStorage; delete globalThis.location;
  }
});


const bench='Bench press (barbell)';
const cards=()=>[...document.querySelectorAll('.exercise-card')];
const titles=()=>cards().map(c=>c.querySelector('h2').textContent);
const raw=(n)=>JSON.parse(JSON.stringify(curr().exercises[n]));
const benchWeight=(n,i=1)=>query(`${bench} set ${i} weight in kg`,cards()[n]);
const benchReps=(n,i=1)=>query(`${bench} set ${i} reps`,cards()[n]);
async function addMovement(id){
 await click(exactButton('Add exercise')); 
 assert.doesNotMatch(document.querySelector('.exercise-dialog').textContent,/Machine|In workout/);
 await pickItem(id);
 assert.equal(document.querySelector('.exercise-dialog'),null);
}
async function setupChoice(index,label){
 const machine=cards()[index].querySelector('.machine-dropdown-trigger');
 await click(machine); await click(menuButton('Sample Gym / '+label));
 assert.equal(dialog(),null);
}

test('repeat block desktop: Bench A then Bench default A can become B without touching the first',async()=>{
 reset();stage6Context(1280);let app;
 const {demoBenchA,demoBenchB}=fixtureReferences;
 try {
  app=await mount();await settle(request(),{workouts:[],nextCursor:null});await settle(request('POST','/api/exercises'),{exercises:catalogFixture});
  await click(button('Start a workout'));await pickItem('test-barbell-press');
  assert.equal(curr().exercises[0].machineId,undefined);
  await setupChoice(0,'Flat Bench A');
  await input(benchWeight(0),'32.50');await input(benchReps(0),'9');
  const first=raw(0);assert.equal(first.machineId,demoBenchA);assert.equal(first.blockId,first.id);
  const row=cards()[0];
  await addMovement('test-barbell-press');
  assert.deepEqual(titles(),[bench,bench]);
  assert.equal(cards()[0],row);assert.equal(benchWeight(0).disabled,false);
  assert.deepEqual(raw(0),first);
  assert.equal(raw(1).machineId,demoBenchA);assert.equal(raw(1).machineDefault,true);
  assert.notEqual(raw(1).blockId,first.blockId);assert.equal(raw(1).blockId,raw(1).id);
  assert.equal(benchWeight(1).value,'');assert.equal(benchReps(1).value,'');
  await setupChoice(1,'Flat Bench B');
  assert.deepEqual(raw(0),first);assert.equal(raw(1).machineId,demoBenchB);assert.equal(raw(1).machineDefault,undefined);
  assert.equal(cards()[0],row);assert.equal(benchWeight(0).value,'32.50');
  await click(exactButton('Add set',row));
  assert.equal(raw(0).sets.length,first.sets.length+1);
  assert.deepEqual(raw(0).sets.slice(0,-1),first.sets);
  assert.equal(raw(1).sets.length,3);assert.equal(titles().length,2);
  await input(benchWeight(1),'39.25');
  assert.equal(benchReps(1).value,'');
  const partial=sessionStorage.getItem(KEY);
  const toggle=query('View photo of Sample Gym / Flat Bench B',cards()[1]);
  await click(toggle);
  assert.ok(document.querySelector('.machine-photo-lightbox'));
  await escapeMenu();
  await act(async()=>{await new Promise(r=>setTimeout(r,25));});
  assert.equal(document.activeElement,toggle);
  assert.equal(document.querySelector('.machine-photo-lightbox'),null);
  assert.equal(sessionStorage.getItem(KEY),partial);
  assert.equal(benchWeight(1).value,'39.25');
  assert.equal(benchReps(1).value,'');
  assert.equal(benchWeight(0).value,'32.50');

 }finally{if(app)await app.unmount();localStorage.clear();delete globalThis.localStorage;delete globalThis.location;}
});

test('repeat block mobile: Bench A, Triceps, Bench A remain in order on exact API save and rehydrate',async()=>{
 reset();stage6Context(390);let app;
 const {demoBenchA}=fixtureReferences;
 const {createServer}=await import('./support/workouts-server.mjs');
 const {progressPoints,previousExercise,setupIdentity}=await import('../lib/workouts.ts');
 const server=createServer();
 const read=async()=>(await (await server.request()).json()).workouts;
 async function mountRows(){const view=await mount();await settle(request(),{workouts:await read(),nextCursor:null});await settle(request('POST','/api/exercises'),{exercises:catalogFixture});return view;}
 try {
  for(const c of catalogFixture)server.sql.prepare('INSERT INTO exercise_catalog VALUES (?,?,?)').run(c.id,c.name,c.normalized_key);
  app=await mountRows();
  await click(button('Start a workout'));await pickItem('test-barbell-press');
  await setupChoice(0,'Flat Bench A');
  await input(benchWeight(0),'32.50');await input(benchReps(0),'9');
  const first=raw(0);
  await addMovement('test-triceps');
  assert.equal(raw(1).machineId,undefined);
  await input(query('Triceps pushdown set 1 weight in kg'),'11.5');
  await input(query('Triceps pushdown set 1 reps'),'12');
  const middle=raw(1);
  await addMovement('test-barbell-press');
  assert.deepEqual(titles(),[bench,'Triceps pushdown',bench]);
  assert.deepEqual(raw(0),first);assert.deepEqual(raw(1),middle);
  assert.equal(raw(2).machineId,demoBenchA);assert.equal(raw(2).machineDefault,true);
  assert.equal(benchWeight(0).disabled,false);assert.equal(benchWeight(2).value,'');
  await input(benchWeight(2),'35.00');await input(benchReps(2),'8');
  const w=JSON.parse(sessionStorage.getItem(KEY)).draft;
  assert.equal(new Set(w.exercises.map(e=>e.blockId)).size,3);
  const response=await server.request('/api/workouts',{method:'PUT',body:JSON.stringify(w)});assert.equal(response.status,200);
  const {workout:saved}=await response.json();
  assert.deepEqual(saved.exercises,w.exercises);
  const before=server.row(saved.id);
  await app.unmount();app=undefined;reset();app=await mountRows();
  assert.deepEqual(titles(),[bench,'Triceps pushdown',bench]);
  assert.equal(benchWeight(0).value,'32.50');assert.equal(benchWeight(0).disabled,false);
  assert.equal(benchWeight(2).value,'35.00');assert.equal(benchWeight(2).disabled,false);
  assert.deepEqual(server.row(saved.id),before);
  // Model the normally completed already-persisted row, then filter its actual stored sets.
  const finished={...saved,completedAt:'2026-11-11T10:06:00.000Z'};
  assert.deepEqual(progressPoints([finished],bench,setupIdentity(undefined,demoBenchA)).map(r=>[r.weight,r.reps,r.sets]),[[35,8,2]]);
  assert.equal(previousExercise([finished],bench,'Sample Gym / Flat Bench A',demoBenchA).sets[0].weight,'35.00');
 }finally{if(app)await app.unmount();server.close();localStorage.clear();delete globalThis.localStorage;delete globalThis.location;}
});

test('machine thumbnail directly opens exact A/B photo in 390px active, frozen and historical groups; no-photo camera stays separate',async()=>{
 reset();stage6Context(390);let app;
 const {demoBenchA,demoBenchB,demoCableA}=fixtureReferences;
 const {syntheticBenchA,syntheticBenchB}=fixtureReferences;
 const {savePhoto}=await import('../lib/private-training-reference.ts');
 const nameA='Sample Gym / Flat Bench A',nameB='Sample Gym / Flat Bench B';
 const tile=c=>c.querySelector('.exercise-title-line .machine-title-tile');
 const uuid=()=>crypto.randomUUID();
 const x=uuid(), y=uuid(), cableId=uuid(), plain=uuid();
 const parent={id:x,blockId:x,catalogId:'test-barbell-press',name:bench,machineId:demoBenchA,setup:nameA,sets:[{id:uuid(),weight:'32.50',reps:'9',done:true}]};
 const fresh={id:y,blockId:x,catalogId:'test-barbell-press',name:bench,machineId:demoBenchB,setup:nameB,sets:[{id:uuid(),weight:'',reps:'',done:false}]};
 const noPhoto={id:cableId,blockId:cableId,catalogId:'test-cable-fly',name:'Cable fly',machineId:demoCableA,setup:'Sample Gym / Left Stack',sets:[{id:uuid(),weight:'',reps:'',done:false}]};
 const noMachine={id:plain,blockId:plain,catalogId:'test-leg-press',name:'Leg press',sets:[{id:uuid(),weight:'',reps:'',done:false}]};
 const current={...workout('Synthetic photo demo current',3),exercises:[parent,fresh,noPhoto,noMachine]};
 const historical={...workout('Synthetic photo demo past',3),id:uuid(),completedAt:'2026-11-11T10:04:00.000Z',exercises:[parent,{...fresh,sets:[{id:uuid(),weight:'80',reps:'6',done:true}]}]};
 const srcA='data:image/jpeg;base64,'+readFileSync(new URL('../../fixture-images/bench-A.jpg',import.meta.url),'base64');
 try {
  app=await mount();
  await settle(request(),{workouts:[current,historical],nextCursor:null});
  await settle(request('POST','/api/exercises'),{exercises:catalogFixture});
  assert.notEqual(syntheticBenchA,srcA);
  await act(async()=>{savePhoto(localStorage,demoBenchA,{thumb:syntheticBenchA,full:srcA});await tick();});
  const [earlier,open,cable,unassigned]=cards();
  assert.equal(tile(earlier).getAttribute('src'),syntheticBenchA);
  assert.equal(tile(open).getAttribute('src'),syntheticBenchB);
  assert.notEqual(tile(earlier).getAttribute('src'),tile(open).getAttribute('src'));
  assert.equal(tile(earlier).alt,'Reference photo of '+nameA);
  assert.equal(tile(open).alt,'Reference photo of '+nameB);
  assert.equal(tile(open).getAttribute('width'),'36');assert.equal(tile(open).getAttribute('height'),'36');
  assert.ok(query(bench+' set 1 weight in kg',earlier).disabled);
  assert.equal(document.querySelector('img.photo-full'),null);
  assert.ok(![...document.images].some(n=>n.getAttribute('src')===srcA));
  assert.equal(tile(cable),null);assert.equal(tile(unassigned),null);
  assert.equal(unassigned.querySelector('.machine-title-photo-button'),null);
  assert.equal(dom.window.innerWidth,390);
  const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
  assert.match(css,/\.exercise-title-line \{[^}]*flex-wrap:nowrap[^}]*\}/);
  assert.match(css,/max-width:540px\) \{ \.machine-title-photo-button \{[^}]*width:44px/);
  capture('mobile-machine-thumbnails',cards().map(c=>c.outerHTML).join(''));
  const camera=query('Add photo for Sample Gym / Left Stack',cable);
  assert.ok(camera);await click(camera);
  assert.ok(exactButton('Take photo',dialog()));assert.ok(exactButton('Choose from library',dialog()));
  assert.equal(dialog().querySelector('img'),null);assert.equal(dialog().querySelector('textarea'),null);
  assert.equal(sessionStorage.getItem(KEY),null);
  await escapeMenu();
  await act(async()=>{await new Promise(r=>setTimeout(r,25));});

  const lightbox=()=>document.querySelector('.machine-photo-lightbox');
  const thumbA=query('View photo of '+nameA,earlier);
  const thumbB=query('View photo of '+nameB,open);
  const beforePhoto=[...Array(localStorage.length)].map((_,i)=>localStorage.key(i)).sort().map(k=>[k,localStorage.getItem(k)]);
  const beforeRequests=pending.length;
  assert.ok(![...document.images].some(n=>n.getAttribute('src')===srcA));
  await click(thumbA);
  assert.equal(lightbox().querySelector('.machine-photo-expanded').getAttribute('src'),srcA);
  assert.equal(lightbox().querySelector('.machine-photo-expanded').getAttribute('alt'),'Reference photo of '+nameA);
  assert.equal(lightbox().querySelector('textarea, input, .reference-actions'),null);
  assert.ok(!exactButton('Enlarge photo',lightbox()));
  assert.match(css,/\.machine-photo-lightbox \{[^}]*100vw[^}]*100dvh[^}]*overflow:auto/);
  assert.match(css,/\.machine-photo-expanded \{[^}]*width:100%[^}]*100dvh[^}]*object-fit:contain/);
  capture('mobile-machine-photo-lightbox',lightbox().outerHTML);
  await escapeMenu();
  await act(async()=>{await new Promise(r=>setTimeout(r,25));});
  assert.equal(lightbox(),null);
  assert.equal(document.activeElement,thumbA,'Escape returns focus to the exact frozen block thumbnail');
  assert.ok(![...document.images].some(n=>n.getAttribute('src')===srcA));

  await click(thumbB);
  const imageB=lightbox().querySelector('.machine-photo-expanded');
  assert.equal(imageB.alt,'Reference photo of '+nameB);
  assert.equal(imageB.getAttribute('src'),fixtureReferences.fullBenchB);
  assert.notEqual(imageB.getAttribute('src'),syntheticBenchB);
  assert.notEqual(imageB.getAttribute('src'),srcA);
  await click(exactButton('Close',lightbox()));
  await act(async()=>{await new Promise(r=>setTimeout(r,25));});
  assert.equal(lightbox(),null);
  assert.equal(document.activeElement,thumbB,'Close returns focus to active block tile');
  assert.equal(sessionStorage.getItem(KEY),null);
  assert.equal(pending.length,beforeRequests);
  assert.deepEqual([...Array(localStorage.length)].map((_,i)=>localStorage.key(i)).sort().map(k=>[k,localStorage.getItem(k)]),beforePhoto);
  await setupChoice(1,'Flat Bench A');
  assert.equal(tile(earlier).getAttribute('src'),syntheticBenchA);
  assert.equal(tile(open).getAttribute('src'),syntheticBenchA);
  assert.deepEqual(raw(0),parent);assert.equal(raw(1).machineId,demoBenchA);
  await act(async()=>{await new Promise(r=>setTimeout(r,25));});

  const history=[...document.querySelectorAll('[role=tab]')].find(b=>b.textContent==='History');
  await act(async()=>{history.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}));await tick();});
  assert.equal(history.getAttribute('aria-selected'),'true');
  await click(exactButton('View session')||button('Synthetic photo demo past'));
  const imgs=[...document.querySelectorAll('.detail-dialog .machine-title-tile')];
  assert.deepEqual(imgs.map(i=>[i.getAttribute('src'),i.alt]),[[syntheticBenchA,'Reference photo of '+nameA],[syntheticBenchB,'Reference photo of '+nameB]]);
  const historicalDialog=document.querySelector('.detail-dialog');
  const historyB=query('View photo of '+nameB,historicalDialog);
  assert.ok(historyB);
  await click(historyB);
  for(let i=0;i<15&&!lightbox()?.querySelector('.machine-photo-expanded');i++) await act(async()=>{await new Promise(r=>setTimeout(r,15));});
  assert.equal(lightbox().querySelector('.machine-photo-expanded').src,imageB.src);
  assert.ok(document.querySelector('.detail-dialog'),'session detail remains mounted under the lightbox');
  await escapeMenu();
  await act(async()=>{await new Promise(r=>setTimeout(r,25));});
  assert.equal(lightbox(),null);
  assert.equal(document.querySelector('.detail-dialog'),historicalDialog);
  assert.equal(document.activeElement,historyB);

 }finally{
  if(app)await app.unmount();localStorage.clear();delete globalThis.localStorage;delete globalThis.location;
 }
});

test('private owner export backs up pending draft and device references, but keeps emergency workout recovery if references are unreadable',async()=>{
 reset();stage6Context(390);let app;
 const {demoBenchA,syntheticBenchA}=fixtureReferences;
 const {saveNote}=await import('../lib/private-training-reference.ts');
 const restoreCreate=URL.createObjectURL,restoreRevoke=URL.revokeObjectURL,clickOriginal=dom.window.HTMLAnchorElement.prototype.click;
 const downloads=[];
 URL.createObjectURL=blob=>{downloads.push(blob);return 'blob:synthetic-owner-export';};
 URL.revokeObjectURL=()=>{};
 dom.window.HTMLAnchorElement.prototype.click=()=>{};
 try{
  saveNote(localStorage,'test-barbell-press','Synthetic retained private note');
  const legacy=JSON.stringify({draft:workout('Legacy draft open on device',3),outstanding:null});
  sessionStorage.setItem(KEY,legacy);
  app=await mount();await settle(request(),{workouts:[workout('Existing saved workout',3)],nextCursor:null});
  await settle(request('POST','/api/exercises'),{exercises:catalogFixture});
  assert.equal(query('Workout name').value,'Legacy draft open on device');
  await click(query('Export workout log'));
  const full=JSON.parse(await downloads[0].text());
  assert.equal(full.schemaVersion,3);
  assert.equal(full.unsavedDraft.name,'Legacy draft open on device');
  assert.deepEqual(full.privateReferences.notes,[{catalogId:'test-barbell-press',note:'Synthetic retained private note'}]);
  assert.equal(full.privateReferences.photos.find(m=>m.machineId===demoBenchA).thumb,syntheticBenchA);
  assert.ok(!Object.hasOwn(full,'retiredWorkoutIds'));
  const corrupt='stackd.preview.reference.v1:photo:'+demoBenchA;
  localStorage.setItem(corrupt,'interrupted storage value');
  await click(query('Export workout log'));
  const recovery=JSON.parse(await downloads[1].text());
  assert.equal(recovery.privateReferenceExport,'unavailable');
  assert.equal(recovery.unsavedDraft.name,'Legacy draft open on device');
  assert.equal(recovery.workouts[0].name,'Existing saved workout');
  assert.ok(!Object.hasOwn(recovery,'privateReferences'));
  assert.equal(sessionStorage.getItem(KEY),legacy);
  assert.equal(localStorage.getItem(corrupt),'interrupted storage value');
 }finally{
  if(app)await app.unmount();
  URL.createObjectURL=restoreCreate;URL.revokeObjectURL=restoreRevoke;dom.window.HTMLAnchorElement.prototype.click=clickOriginal;
  localStorage.clear();delete globalThis.localStorage;delete globalThis.location;
 }
});
