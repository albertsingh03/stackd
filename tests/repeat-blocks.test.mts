import {test} from 'node:test';
import assert from 'node:assert/strict';
import {freshWorkout, progressPoints, previousExercise, setupIdentity, workoutSchema, type Exercise, type Workout} from '../lib/workouts.ts';
import {closedSegment, lastConfirmedMachine, selectMachineForFuture} from '../lib/machine-segments.ts';
import {machineLabel, type Machine} from '../lib/private-training-reference.ts';

const a:Machine={id:crypto.randomUUID(),gym:'Sample Gym',name:'Bench A'};
const b:Machine={id:crypto.randomUUID(),gym:'Sample Gym',name:'Bench B'};
const bench='Bench press (barbell)', family='bench-exact';
const group=(machine:Machine,weight:string,reps:string,flags?: Pick<Exercise,'machineDefault'|'machineSelectedAt'>):Exercise=>{
 const id=crypto.randomUUID();
 return {id,blockId:id,catalogId:family,name:bench,machineId:machine.id,setup:machineLabel(machine),sets:[{id:crypto.randomUUID(),weight,reps,done:true}],...flags};
};
const whole=(exercises:Exercise[]):Workout=>({...freshWorkout(Date.parse('2026-11-11T10:00:00.000Z')),exercises});

test('independent repeat blocks share only same-machine trends; latest matching raw setup becomes Previous',()=>{
 const x=group(a,'32.50','9'), y=group(b,'99.00','2'), z=group(a,'35.00','8',{machineDefault:true});
 const w={...whole([x,y,z]),completedAt:'2026-11-11T10:15:00.000Z'};
 const original=JSON.stringify(w);
 assert.equal(workoutSchema.safeParse(w).success,true);
 assert.deepEqual(progressPoints([w],bench,setupIdentity(undefined,a.id)).map(p=>[p.weight,p.reps,p.sets]),[[35,8,2]]);
 assert.deepEqual(progressPoints([w],bench,setupIdentity(undefined,b.id)).map(p=>[p.weight,p.reps,p.sets]),[[99,2,1]]);
 assert.equal(previousExercise([w],bench,machineLabel(a),a.id)?.sets[0].weight,'35.00');
 assert.equal(previousExercise([w],bench,machineLabel(b),b.id)?.sets[0].weight,'99.00');
 assert.equal(JSON.stringify(w),original);
});

test('switching only freezes segments of its own independent block, never another occurrence',()=>{
 const first=group(a,'32.50','9'), second=group(b,'99.00','2');
 const draft=whole([first,second]);
 const changed=selectMachineForFuture(draft,second.id,a,12).workout!;
 const [old,anchor,latest]=changed.exercises;
 assert.deepEqual([old,anchor],[first,second]);
 assert.equal(closedSegment(changed,0),false);
 assert.equal(closedSegment(changed,1),true);
 assert.equal(closedSegment(changed,2),false);
 assert.equal(latest.blockId,second.id);assert.notEqual(latest.id,latest.blockId);
 assert.equal(latest.machineId,a.id);assert.equal(latest.machineSelectedAt,12);
 assert.ok(latest.sets.every(s=>!s.weight&&!s.reps));
 assert.equal(workoutSchema.safeParse(changed).success,true);
 assert.equal(workoutSchema.safeParse({...changed,exercises:[anchor,old,latest]}).success,false);
});

test('explicit current selection wins, a carried default cannot update recency, and historical evidence is optional',()=>{
 const old={...whole([group(b,'10','12')]),completedAt:'2026-11-11T10:15:00.000Z'};
 const confirmed=group(a,'32.50','9',{machineSelectedAt:20});
 const other=group(b,'10','12',{machineSelectedAt:5});
 const auto=group(b,'2','15',{machineDefault:true});
 const current=whole([confirmed,other,auto]);
 assert.equal(lastConfirmedMachine([old],{catalogId:family},[a,b],current)?.id,a.id);
 assert.equal(lastConfirmedMachine([old],{catalogId:family},[a,b],whole([auto]))?.id,b.id);
 assert.equal(lastConfirmedMachine([],{catalogId:family},[a,b],whole([auto])),undefined);
 assert.equal(lastConfirmedMachine([old],{catalogId:'unrelated'},[a,b],current),undefined);
 assert.equal(lastConfirmedMachine([old],{catalogId:family},[b],current),undefined);
});
