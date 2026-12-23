import { z } from 'zod';
import { sydneyDay } from './food-model';
const amount=z.number().min(.1).max(4000), nutrient=z.number().min(0).max(4000);
const id=z.string().min(1).max(96).regex(/^[a-zA-Z0-9_-]+$/), name=z.string().trim().min(1).max(160);
const legacySource=/^https:\/\/(www\.foodstandards\.gov\.au|rokebynutrition\.com)\//;
const brandSource={mcd:/^https:\/\/www\.mcdonalds\.com\/au\//,hj:/^https:\/\/www\.hungryjacks\.com\.au\//};
const source=z.string().max(256).url();
const part=z.object({amount,food:z.object({id,name,unit:z.enum(['g','mL','serve']),brand:z.enum(['mcd','hj']).optional(),base:amount,values:z.object({kcal:z.number().min(0).max(20000),protein:nutrient,carbs:nutrient,fat:nutrient}),source:source.optional(),detail:z.string().max(200).optional()})}).refine(({amount,food})=>{
 const {id,unit,brand,source,base,values}=food;
 if(id.startsWith('manual-'))return unit==='serve'&&!brand&&!source&&base===1&&amount===1;
 if(values.kcal>4000)return false;
 if(brand)return unit==='serve'&&base===1&&id.startsWith(`${brand}-`)&&!!source&&brandSource[brand].test(source);
 return unit!=='serve'&&(!source||legacySource.test(source));
});
const meal=z.object({id,name,parts:z.array(part).min(1).max(12)});
const entry=meal.extend({day:z.string(),timing:z.enum(['No tag','Pre-workout','Post-workout'])});
const unique=<T extends {id:string}>(items:T[])=>new Set(items.map(i=>i.id)).size===items.length;
export function validFoodKey(key:string,today=sydneyDay()) {
 if(key==='usuals')return true;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(key)||key<'2000-01-01'||key>today)return false;
 const d=new Date(`${key}T12:00:00Z`);
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===key;
}
export function parseFoodWrite(key:string,body:unknown){
 const revision=z.number().int().min(0).max(2_147_483_646);
 return key==='usuals'?z.object({revision,rows:z.array(meal).max(30).refine(unique)}).safeParse(body):z.object({revision,rows:z.array(entry).max(150).refine(items=>unique(items)&&items.every(x=>x.day===key))}).safeParse(body);
}
