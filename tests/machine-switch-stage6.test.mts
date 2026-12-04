import test from 'node:test';
import assert from 'node:assert/strict';
import { workout, createServer } from './support/workouts-server.mjs';
import { closedSegment, lastConfirmedMachine, selectMachineForFuture } from '../lib/machine-segments.ts';
import { exerciseKey } from '../lib/exercise-catalog.ts';
import { exportReference, linkExerciseMachine, readExerciseMachines, saveMachine } from '../lib/private-training-reference.ts';
import { previousExercise, type Workout } from '../lib/workouts.ts';

const first = { id:'a6600000-0000-4000-8000-000000000001', name:'Left', gym:'' };
const next = { id:'a6600000-0000-4000-8000-000000000002', name:'Right', gym:'Other Gym' };
const example = (): Workout => ({...workout('Synthetic current',0),exercises:[{
  id:crypto.randomUUID(),catalogId:'fly',name:'Cable fly',sets:[{id:crypto.randomUUID(),weight:'07.00',reps:'10',done:true}]
}]});
test('a blank or partial group can stay ordinary; a complete untagged set never changes when switching to or off a machine', () => {
  const w=example();
  const raw=JSON.stringify(w);
  const partial={...w,exercises:[{...w.exercises[0],sets:[{...w.exercises[0].sets[0],reps:'',done:false}]}]};
  assert.match(selectMachineForFuture(partial,partial.exercises[0].id,first).error!,/partial/);
  const chosen=selectMachineForFuture(w,w.exercises[0].id,first).workout!;
  assert.equal(JSON.stringify(w),raw);
  assert.deepEqual(chosen.exercises[0],w.exercises[0]); assert.equal(chosen.exercises[0].machineId,undefined);
  assert.equal(chosen.exercises[1].setup,'Left');
  assert.ok(closedSegment(chosen,0));
  assert.ok(chosen.exercises[1].sets.every(s => !s.weight && !s.reps));
  assert.equal(selectMachineForFuture(chosen,chosen.exercises[0].id,next).workout,undefined);
  const clear=selectMachineForFuture(chosen,chosen.exercises[1].id).workout!;
  assert.equal(clear.exercises[1].machineId,undefined); assert.deepEqual(clear.exercises[0],w.exercises[0]);
  assert.equal(previousExercise([],w.exercises[0].name),undefined);
});

test('suggestion needs exact family and completed tagged sets; hints never modify input or guess from untagged/similar records', () => {
  const w=example(), old={...w,completedAt:w.startedAt,exercises:[{...w.exercises[0],setup:'Left',machineId:first.id}]};
  const newer={...w,startedAt:'2026-11-20T08:00:00.000Z',completedAt:'2026-11-20T09:00:00.000Z'};
  const copy=structuredClone(w);
  assert.equal(lastConfirmedMachine([newer,old],w.exercises[0],[first,next])?.id,first.id);
  assert.equal(lastConfirmedMachine([newer,old],{...w.exercises[0],catalogId:'other'},[first,next]),undefined);
  assert.equal(lastConfirmedMachine([newer],w.exercises[0],[first,next]),undefined);
  assert.deepEqual(copy,w);
});

test('more than 48 user profiles can link to the exact exercise; export records links without guessing another family', () => {
  const store=new Map<string,string>();
  const s={
    get length(){return store.size;}, key:(i:number)=>[...store.keys()][i]??null,
    getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>{store.set(k,v);},removeItem:(k:string)=>{store.delete(k);}
  };
  for(let i=0;i<55;i++) {
    const m=saveMachine(s,{name:`Synthetic machine ${i}`});
    linkExerciseMachine(s,'fly',m.id);
  }
  assert.equal(readExerciseMachines(s,'fly').length,55);
  assert.deepEqual(readExerciseMachines(s,'leg'),[]);
  assert.equal(exportReference(s).exerciseMachines?.length,55);
});

test('current actual writer persists frozen machine segments and rejects relabel, raw-set rewrite or orphan reopening', async () => {
  const server=createServer();
  try {
    server.sql.prepare('INSERT INTO exercise_catalog VALUES (?,?,?)').run('fly','Cable fly',exerciseKey('Cable fly'));
    const initial=example();
    const put=(v:unknown)=>server.request('/api/workouts',{method:'PUT',body:JSON.stringify(v)});
    const r=await put(initial); assert.equal(r.status,200);
    const {workout:old}=await r.json();
    const split=selectMachineForFuture(old,old.exercises[0].id,next).workout!;
    assert.equal((await put({...old,exercises:[{...old.exercises[0],setup:'Incorrect',machineId:next.id}]})).status,409);
    const wrong=structuredClone(split); wrong.exercises[0].sets[0].weight='09.00';
    assert.equal((await put(wrong)).status,409);
    const accepted=await put(split); assert.equal(accepted.status,200);
    const {workout:saved}=await accepted.json();
    assert.deepEqual(saved.exercises[0],old.exercises[0]);
    const row=server.row(saved.id);
    assert.equal((await put({...saved,exercises:[saved.exercises[0]]})).status,409);
    assert.deepEqual(server.row(saved.id),row);
  } finally {server.close();}
});
