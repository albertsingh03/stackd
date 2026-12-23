export type Macro = { kcal:number; protein:number; carbs:number; fat:number };
export type Chain = 'mcd' | 'hj';
export type Food = { id:string; name:string; unit:'g'|'mL'|'serve'; brand?:Chain; base:number; values:Macro; source?:string; detail?:string };
export type Part = { food:Food; amount:number };
export type Meal = { id:string; name:string; parts:Part[] };
export type Timing = 'No tag' | 'Pre-workout' | 'Post-workout';
export const timings:Timing[]=['No tag','Pre-workout','Post-workout'];
export type Entry = Meal & { day:string; timing:Timing; };
export const EMPTY:Macro={kcal:0,protein:0,carbs:0,fat:0};
export const keys=['kcal','protein','carbs','fat'] as const;
const af=(id:string,name:string,portion:number,data:number[],detail?:string):Part=>({food:{id,name,unit:'g',base:100,values:{kcal:data[0]/4.184,protein:data[1],carbs:data[2],fat:data[3]},source:'https://www.foodstandards.gov.au/science-data/food-nutrient-databases/afcd/search/food/'+id,detail},amount:portion});
const oats=af('F006143','Rolled oats',50,[1564,12.2,54.5,9.5],'Weighed dry, before soaking');
const berries=af('F001289','Frozen blueberries',80,[208,0.5,10.7,0],'Frozen, unsweetened');
const strawberries=af('F008951','Frozen strawberries',80,[132,.7,5.6,.2]);
const egg=af('F003721','Boiled eggs',100,[569,12.4,.7,9.4],'100 g is about 2 eggs without shells');
const thigh=af('F002804','Chicken thigh',150,[733,24.2,0,8.7],'Cooked weight, skinless, no added oil');
const raw=af('F002806','Chicken thigh (raw)',150,[436,19.1,0,3],'Raw weight, skinless');
const skin=af('F002807','Chicken thigh (skin on)',150,[987,23.1,0,16.1],'Cooked weight, skin on, no added oil');
const rice=af('F007661','White rice',150,[659,3.1,34.7,.2],'Cooked weight');
const banana=af('F000262','Banana',120,[399,1.4,19.9,.2],'Peeled weight');
const milk:Part={food:{id:'ROKEBY',name:'Rokeby FitMilk Light',unit:'mL',base:100,values:{kcal:43,protein:5,carbs:2.5,fat:1.5},detail:'Label reference: 43 kcal per 100 mL. Check your carton.',source:'https://rokebynutrition.com/en-sg/products/fitmilk-light'},amount:250};
export const foods=[thigh,egg,oats,berries,milk,banana,rice,strawberries,raw,skin];
export const usuals:Meal[]=[{id:'oats-berries',name:'Soaked oats & blueberries',parts:[oats,berries]},{id:'chicken',name:'Air-fryer chicken thigh',parts:[thigh]},{id:'eggs',name:'Two boiled eggs',parts:[egg]},{id:'milk-banana',name:'Rokeby milk & banana',parts:[milk,banana]}];
export const simple=(f:Part):Meal=>({id:f.food.id,name:f.food.name,parts:[f]});
export function sum(parts:Part[]):Macro { const m={...EMPTY}; for (const p of parts) for (const k of keys) m[k]+=p.food.values[k]*p.amount/p.food.base; return m; }
export const display=(n:number,d=0)=>new Intl.NumberFormat('en-AU',{maximumFractionDigits:d}).format(n);
export function sydneyDay(now=new Date()) { const d=Object.fromEntries(new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value])); return `${d.year}-${d.month}-${d.day}`; }
export function moveDay(day:string,delta:number) { const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10); }
export const niceDay=(day:string)=>new Intl.DateTimeFormat('en-AU',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'}).format(new Date(`${day}T12:00:00Z`));
// Calendar boundaries are Sydney dates, not fixed 24-hour windows (DST can change the day length).
export function nextSydneyMidnight(now=new Date()):number {
 const t=now.getTime(), key=sydneyDay(now);let lo=t,hi=t+27*60*60*1000;
 while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(sydneyDay(new Date(mid))===key)lo=mid;else hi=mid;}
 return hi;
}
export function diaryDay(today:string,selected:string|null):string {return selected!==null&&selected<today?selected:today;}
export function dailyRecord(entries:Entry[], day:string){const rows=entries.filter(e=>e.day===day);return {day,rows,totals:sum(rows.flatMap(e=>e.parts))};}
