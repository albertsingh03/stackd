import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer,workout} from './support/workouts-server.mjs';
import {dailyRecord,foods,nextSydneyMidnight,sydneyDay,type Entry} from '../lib/food-model.ts';
const old='2026-01-10',next='2026-01-11';
const part={...foods[0],amount:180};
const row:Entry={id:'test-chicken',name:'Chicken',day:old,timing:'Post-workout',parts:[part]};
const uri=(date=old)=>`/api/food?key=${date}`;
const body=(rows:unknown,revision=0)=>({method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({rows,revision})});
test('Sydney rollover, including the 23- and 25-hour days',()=>{
 for(const [start,end] of [['2026-01-09T13:00:00Z','2026-01-10T13:00:00Z'],['2026-04-04T13:00:00Z','2026-04-05T14:00:00Z'],['2026-10-03T14:00:00Z','2026-10-04T13:00:00Z']]){
  const next=nextSydneyMidnight(new Date(start));assert.equal(next,Date.parse(end));assert.notEqual(sydneyDay(new Date(next-1)),sydneyDay(new Date(next)));
 }
});
test('real route persists separate days, rejects stale writes, and never touches workouts',async()=>{
 const s=createServer();try{
  const w=workout();s.seed(w);const before=s.row(w.id);const count=s.operations.length;
  const guest=await s.request(uri(),{user:null});assert.equal(guest.status,401);
  const cross=await s.request(uri(),{...body([row]),headers:{'content-type':'application/json',origin:'https://other.test'}});assert.equal(cross.status,403);
  assert.equal((await s.request(uri(),body([{...row,day:next}]))).status,400);
  assert.equal((await s.request(uri('2026-02-30'))).status,400);
  const saved=await s.request(uri(),body([row]));assert.equal(saved.status,200);assert.match(saved.headers.get('cache-control')??'',/no-store/);
  assert.equal((await saved.json()).revision,1);
  const retry=await s.request(uri(),body([row]));assert.equal((await retry.json()).revision,1);
  const loaded=await (await s.request(uri())).json();assert.equal(loaded.revision,1);assert.equal(Math.round(dailyRecord(loaded.rows,old).totals.kcal),315);
  assert.deepEqual(await (await s.request(uri(next))).json(),{revision:0,rows:[]});
  assert.deepEqual(await (await s.request(uri(),{user:'different-owner'})).json(),{revision:0,rows:[]});
  assert.equal((await s.request(uri(),body([{...row,name:'stale'}]))).status,409);
  const edited={...row,parts:[{...part,amount:150}]};
  assert.equal((await s.request(uri(),body([edited],1))).status,200);
  assert.equal(Math.round(dailyRecord((await (await s.request(uri())).json()).rows,old).totals.kcal),263);
  assert.equal((await s.request(uri('usuals'),body([{id:'usual-1',name:'Lunch',parts:[part]}]))).status,200);
  assert.equal((await (await s.request(uri('usuals'))).json()).rows.length,1);
  assert.equal((await s.request(uri(),body([],2))).status,200);
  assert.deepEqual(await (await s.request(uri())).json(),{revision:3,rows:[]});
  assert.ok(s.operations.slice(count).every(x=>x.query.includes('food_diary_documents')));
  assert.deepEqual(s.row(w.id),before);
 }finally{s.close();}
});
