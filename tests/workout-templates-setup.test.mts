import test from 'node:test';
import assert from 'node:assert/strict';
import { freshWorkout, WORKOUT_TEMPLATES, previousExercise, progressPoints, setupGroups, workoutSchema } from '../lib/workouts.ts';
import { createServer, workout } from './support/workouts-server.mjs';
import { exerciseKey } from '../lib/exercise-catalog.ts';

test('exact three immutable empty templates start fresh and recording a workout does not mutate templates', () => {
 assert.deepEqual(WORKOUT_TEMPLATES.map(t=>t.name),['Chest / Side Delts / Biceps','Legs','Back / Rear & Side Delts / Triceps']);
 const ids=new Set(WORKOUT_TEMPLATES.map(t=>t.id)); assert.equal(ids.size,3);
 for(const t of WORKOUT_TEMPLATES) {
  const one=freshWorkout(0,t.id),two=freshWorkout(0,t.id);
  assert.notEqual(one.id,two.id);assert.equal(one.name,t.name);assert.equal(one.completedAt,null);assert.deepEqual(one.exercises,[]);
  one.name='A real session only'; assert.equal(two.name,t.name);
  assert.deepEqual(workoutSchema.parse(two),two);
 }
 assert.equal(freshWorkout(0).name,'Workout');
});

const make=(setup?:string,weight='20',name='Cable fly')=>{
 const w=workout('Session',2,true);
 return {...w,exercises:[{...w.exercises[0],name,...(setup?{setup}:{}),sets:[{...w.exercises[0].sets[0],weight,reps:'8'}]}]};
};
test('cable previous sets and top values never cross setup groups and untagged never implies matching',()=>{
 const a=make('Gym A / Pulley 1','12.25'), b=make('Gym B / Pulley 2','35'), old=make(undefined,'99');
 const history=[old,b,a];const immutable=JSON.stringify(history);
 assert.equal(previousExercise(history,'Cable fly'),undefined);
 assert.equal(previousExercise(history,'Cable fly','Gym A  / Pulley 1')?.sets[0].weight,'12.25');
 assert.deepEqual(setupGroups(history,'Cable fly').map(g=>g[1]),['Untagged baseline','Gym A / Pulley 1','Gym B / Pulley 2']);
 assert.equal(progressPoints(history,'Cable fly','Gym A / Pulley 1')[0].weight,12.25);
 assert.equal(progressPoints(history,'Cable fly','Gym B / Pulley 2')[0].weight,35);
 assert.equal(progressPoints(history,'Cable fly')[0].weight,99);
 assert.equal(JSON.stringify(history),immutable);
});
test('ordinary exercise keeps normal previous comparison with no setup request',()=>{
 const w=make(undefined,'50','Bench press (barbell)');
 assert.equal(previousExercise([w],'Bench press (barbell)')?.sets[0].weight,'50');
});

test('actual workout route roundtrips named setup in nested JSON and leaves existing workout untouched', async () => {
 const server=createServer();
 try{
  const old=make();server.seed(old);const oldRow=server.row(old.id);
  server.sql.prepare('INSERT INTO exercise_catalog VALUES (?,?,?)').run('test-id','Cable fly',exerciseKey('Cable fly'));
  const fresh=freshWorkout(Date.parse('2026-11-12T10:00:00.000Z'),'legs');
  const e=make('Gym B / Pulley 2','22.50').exercises[0];
  assert.equal((await server.request('/api/workouts',{method:'PUT',body:JSON.stringify(fresh)})).status,200);
  const finished={...fresh,revision:1,completedAt:'2026-11-12T10:01:00.000Z',exercises:[e]};
  const r=await server.request('/api/workouts',{method:'PUT',body:JSON.stringify(finished)});assert.equal(r.status,200);
  const data=await (await server.request()).json(), row=data.workouts.find((w: {id:string})=>w.id===fresh.id);
  assert.equal(row.name,'Legs');assert.equal(row.exercises[0].setup,e.setup);assert.equal(row.exercises[0].sets[0].weight,'22.50');
  assert.deepEqual(server.row(old.id),oldRow);assert.ok(!Object.hasOwn(data.workouts.find((w: {id:string})=>w.id===old.id).exercises[0],'setup'));
 }finally{server.close();}
});
