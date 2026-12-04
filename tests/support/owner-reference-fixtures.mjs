// Used only by local Node tests; nothing imports this from app source.
import {readFileSync} from 'node:fs';
import {linkExerciseMachine,savePhoto} from '../../lib/private-training-reference.ts';
const jpg=file=>'data:image/jpeg;base64,'+readFileSync(new URL('../../../fixture-images/'+file,import.meta.url),'base64');
export const demoCableA='a6600000-0000-4000-8000-000000000001';
export const demoCableB='a6600000-0000-4000-8000-000000000002';
export const demoBenchA='b6600000-0000-4000-8000-000000000001';
export const demoBenchB='b6600000-0000-4000-8000-000000000002';
export const syntheticBenchA=jpg('bench-A-thumb.jpg');
export const syntheticBenchB=jpg('bench-B-thumb.jpg');
export const fullBenchB=jpg('bench-B.jpg');
export function seedSyntheticReferences(s) {
 for(const [id,name,catalogue,img] of [
   [demoCableA,'Left Stack','test-cable-fly'],[demoCableB,'Right Stack','test-cable-fly'],
   [demoBenchA,'Flat Bench A','test-barbell-press',{thumb:syntheticBenchA,full:jpg('bench-A.jpg')}],
   [demoBenchB,'Flat Bench B','test-barbell-press',{thumb:syntheticBenchB,full:fullBenchB}],
 ]) {
    const gym='Sample Gym';
    s.setItem('stackd.preview.reference.v1:machine:'+id,JSON.stringify({id,gym,name}));
    linkExerciseMachine(s,catalogue,id);
    if(img)savePhoto(s,id,img);
 }
}
