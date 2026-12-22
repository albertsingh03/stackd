'use client';
import {useCallback,useRef,useState} from 'react';
import FoodPanel,{type Log} from './food-panel';
import type {Entry,Meal} from '@/lib/food-model';
type FoodDoc={revision:number;rows:(Meal|Entry)[]};
const endpoint=(key:string)=>`/api/food?key=${encodeURIComponent(key)}`;
const noLog:Log={entries:[],saved:[]};
const send=async(key:string,doc:FoodDoc)=>fetch(endpoint(key),{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(doc)});
export default function FoodDiary(){
 const [docs,setDocs]=useState<Record<string,FoodDoc>>({}),[failure,setFailure]=useState('');
 const latest=useRef(docs),generation=useRef(0);
 const replace=(data:Record<string,FoodDoc>)=>{latest.current=data;setDocs(data);};
 const load=useCallback(async(day:string,today:string,yesterday:string)=>{
  const current=++generation.current;setFailure('');
  const keys=[...new Set([day,today,yesterday,'usuals'])];
  try{
   const results=await Promise.all(keys.map(async key=>{
    const res=await fetch(endpoint(key),{cache:'no-store'});
    if(!res.ok)throw Error(res.status===401?'Sign in to open your food diary.':'Your food diary could not load.');
    return [key,(await res.json()) as FoodDoc] as const;
   }));
   if(current===generation.current)replace(Object.fromEntries(results));
  }catch(error){if(current===generation.current)setFailure(error instanceof Error?error.message:'Your food diary could not load.');}
 },[]);
 async function commit(next:Log,base:Log):Promise<boolean>{
  const savedChanged=next.saved!==base.saved;
  const days=[...new Set([...base.entries,...next.entries].map(e=>e.day))].filter(d=>JSON.stringify(base.entries.filter(e=>e.day===d))!==JSON.stringify(next.entries.filter(e=>e.day===d)));
  const key=savedChanged?'usuals':days[0];
  if(!key || days.length>1 || (savedChanged&&days.length>0))return false;
  const doc=latest.current[key]; if(!doc)return false;
  const res=await send(key,{revision:doc.revision,rows:savedChanged?next.saved:next.entries.filter(e=>e.day===key)});
  if(!res.ok)return false;
  const saved=(await res.json()) as FoodDoc;replace({...latest.current,[key]:saved});
  return true;
 }
 const remote:Log=Object.keys(docs).length?{entries:Object.entries(docs).flatMap(([key,doc])=>key==='usuals'?[]:doc.rows as Entry[]),saved:docs.usuals?.rows??[]}:noLog;
 return <FoodPanel remote={remote} commit={commit} load={load} loaded={Object.keys(docs)} loadFailure={failure}/>;
}
