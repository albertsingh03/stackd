"use client";
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {brandName,chainMenu,matchesFood} from '@/lib/chain-menu';
import {dailyRecord,diaryDay,display,foods,keys,moveDay,nextSydneyMidnight,niceDay,simple,sum,sydneyDay,timings,usuals,type Chain,type Entry,type Food,type Macro,type Meal,type Part,type Timing} from '@/lib/food-model';
const iconPaths:Record<string,ReactNode>={
 plus:<path d="M12 5v14M5 12h14"/>, minus:<path d="M5 12h14"/>, right:<path d="m9 18 6-6-6-6"/>, left:<path d="m15 18-6-6 6-6"/>, close:<path d="m6 6 12 12M18 6 6 18"/>, search:<><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></>, edit:<><path d="m14 5 5 5M4 20l4.5-1 11-11a2 2 0 0 0-4-4l-11 11L4 20Z"/></>, food:<><path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18M17 12h4M21 3c-3 1-4 5-4 9v2h4m0-11v18"/></>, bowl:<><path d="M3 11a9 9 0 0 0 18 0H3ZM8 5c0 1-1 2-1 3m5-5c0 2-1 3-1 5m5-3c0 1-1 2-1 3"/></>, check:<path d="m5 12 4 4L19 6"/>, book:<><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6"/></>, bar:<path d="M5 20v-6m7 6V4m7 16V9"/>, dumbbell:<path d="M8 12h8M3 9v6m18-6v6M6 7v10m12-10v10"/>, gear:<><circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2M6 18l2-2m8-8 2-2"/></>};
export function FoodIcon({name,size=19}:{name:string;size?:number}){return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name]}</svg>;}
export type Log={entries:Entry[];saved:Meal[]};
type Draft={id?:string;name:string;parts:Part[];amounts:string[];timing:Timing};
const blank=():Draft=>({name:'',parts:[],amounts:[],timing:'No tag'});
const empty:Log={entries:[],saved:[]};
const newId=()=>globalThis.crypto?.randomUUID?.()??`local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const n=(v:string)=>v.trim()===''||!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(v.trim())?NaN:Number(v.trim().replace(',','.'));
const valid=(x:number)=>Number.isFinite(x)&&x>=.1&&x<=4000;
const kcal=(parts:Part[])=>`${display(sum(parts).kcal)} kcal`;
const portion=(p:Part)=>`${display(p.amount,1)} ${p.food.unit==='serve'?(p.amount===1?'serve':'serves'):p.food.unit}`;
function pickerRow(p:Part,choose:(p:Part)=>void){return <li key={p.food.id}><button className="sf-mainrow" type="button" aria-label={`Select ${p.food.name}${p.food.brand?` from ${brandName[p.food.brand]}`:''}`} onClick={()=>choose(p)}><span><b>{p.food.name}</b><small>{p.food.brand?`${brandName[p.food.brand]} · ${kcal([p])} per serve`:p.food.detail||portion(p)}</small></span><FoodIcon name="right" size={16}/></button></li>;}
const timingStyle=(t:Timing)=>t==='Pre-workout'?'pre':t==='Post-workout'?'post':'plain';
const names=['Calories','Protein','Carbs','Fat'];
const manualBlank={name:'',kcal:'',protein:'',carbs:'',fat:''};
const manualPart=(parts:Part[])=>parts.length===1&&parts[0].food.id.startsWith('manual-')?parts[0]:undefined;
const macroLimit=(k:keyof Macro)=>k==='kcal'?20000:4000;
const cap='Estimates from Australian food data, chain menus and package labels.';
const options={name:'',unit:'g' as Food['unit'],base:'100',kcal:'',protein:'',carbs:'',fat:''};
function macro(parts:Part[]){const m=sum(parts);return <div className="sf-matrix">{keys.map((k,i)=><div key={k}><span>{names[i]}</span><strong>{display(m[k],i?1:0)}<small>{i?' g':' kcal'}</small></strong></div>)}</div>;}
export default function FoodPanel({preview=false,remote,commit,load,loaded,loadFailure}:{preview?:boolean;remote?:Log;commit?:(log:Log,base:Log)=>Promise<boolean>;load?:(day:string,today:string,yesterday:string)=>Promise<void>;loaded?:string[];loadFailure?:string}){
 const [local,setLocal]=useState<Log>(empty), log=remote??local;
 const [wallDay,setWallDay]=useState(sydneyDay),[demoDay,setDemoDay]=useState<string|null>(null),[selectedDay,setSelectedDay]=useState<string|null>(null);
 const today=demoDay??wallDay,day=diaryDay(today,selectedDay);
 useEffect(()=>{let timer:ReturnType<typeof setTimeout>;const refresh=()=>{clearTimeout(timer);const now=new Date();setWallDay(sydneyDay(now));timer=setTimeout(refresh,Math.max(5,nextSydneyMidnight(now)-now.getTime()+10));};refresh();window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);return()=>{clearTimeout(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};},[]);
 const freshDay=()=>diaryDay(demoDay??sydneyDay(),selectedDay);
 const [chain,setChain]=useState<'all'|Chain>('all');
 const [mode,setMode]=useState<'pick'|'chains'|'amount'|'new'|'manual'|null>(null),[draft,setDraft]=useState<Draft>(blank),[query,setQuery]=useState(''),[custom,setCustom]=useState(options),[manual,setManual]=useState(manualBlank);
 const [busy,setBusy]=useState(false), locked=useRef(false),[flash,setFlash]=useState<{text:string;undo?:string}|null>(null),[error,setError]=useState(''),[more,setMore]=useState(false),[askRemove,setAskRemove]=useState(false),[nameMeal,setNameMeal]=useState(false);
 const focusBack=useRef<HTMLElement|null>(null),weight=useRef<HTMLInputElement|null>(null),search=useRef<HTMLInputElement|null>(null),editorHeading=useRef<HTMLHeadingElement>(null);
 const {rows:shown}=dailyRecord(log.entries,day),daily=shown.flatMap(x=>x.parts);
 const previous=moveDay(today,-1),prev=dailyRecord(log.entries,previous);
 const [loading,setLoading]=useState(!!load);
 const refresh=()=>{setLoading(true);void load?.(day,today,previous).finally(()=>setLoading(false));};
 useEffect(()=>{if(!load)return;let stale=false;setLoading(true);void load(day,today,previous).finally(()=>{if(!stale)setLoading(false);});return()=>{stale=true;};},[load,day,today,previous]);
 const awaiting=!!load&&(loading||!loaded?.includes(day)||!loaded?.includes(today));
 const entryDay=useRef(day);
 const recent=[...new Map([...log.entries].reverse().flatMap(e=>manualPart(e.parts)?[]:e.parts).map(p=>[p.food.id,p])).values()].sort((a,b)=>log.entries.findIndex(x=>x.parts.some(p=>p.food.id===a.food.id))-log.entries.findIndex(x=>x.parts.some(p=>p.food.id===b.food.id)));
 const known=[...recent,...foods.filter(p=>!recent.some(r=>r.food.id===p.food.id))];
 const shortcuts=foods.slice(0,3).map(p=>recent.find(r=>r.food.id===p.food.id)??p);
 const starters=known.filter(p=>!p.food.brand);
 const library=query.trim()?[...starters,...chainMenu].filter(p=>matchesFood(p,query)):starters;
 const chainItems=chainMenu.filter(p=>p.food.brand===chain);
 const allUsuals=[...log.saved,...usuals.filter(m=>!log.saved.some(x=>x.name.toLowerCase()===m.name.toLowerCase()))];
 const take=(m:Meal,e?:Entry):Draft=>({id:e?.id,name:m.name,parts:m.parts,amounts:m.parts.map(p=>String(p.amount)),timing:e?.timing??'No tag'});
 const actualParts=draft.parts.map((p,i)=>({...p,amount:n(draft.amounts[i]??'')}));
 const complete=actualParts.length>0&&actualParts.every(p=>valid(p.amount));
 const open=(next:typeof mode)=>{if(!mode){entryDay.current=freshDay();const a=document.activeElement;if(a instanceof HTMLElement)focusBack.current=a;}setMode(next);setError('');setAskRemove(false);};
 function close(){setMode(null);setDraft(blank());setError('');setNameMeal(false);setAskRemove(false);}
 useEffect(()=>{if(!mode)requestAnimationFrame(()=>focusBack.current?.focus({preventScroll:true}));},[mode]);
 useEffect(()=>{if(mode==='amount'){
   editorHeading.current?.scrollIntoView({block:'nearest'});
   const el=weight.current;if(el){el.focus({preventScroll:true});el.select();}else editorHeading.current?.focus({preventScroll:true});
 } else if(mode==='pick'||mode==='chains'||mode==='manual'){editorHeading.current?.scrollIntoView({block:'nearest'});editorHeading.current?.focus({preventScroll:true});}},[mode,draft.parts.length]);
 const choose=(p:Part)=>{setDraft(d=>d.parts.length?{...d,name:d.parts.length===1&&!d.id?'':d.name,parts:[...d.parts,p],amounts:[...d.amounts,String(p.amount)]}:take(simple(p)));open('amount');};
 const enterPick=()=>{setDraft(blank());setQuery('');setChain('all');setNameMeal(false);open('pick');};
 const enterAmount=(meal:Meal,entry?:Entry)=>{setDraft(take(meal,entry));setNameMeal(false);const p=manualPart(meal.parts);if(p){const m=sum(meal.parts);setManual({name:meal.name,kcal:String(m.kcal),protein:String(m.protein),carbs:String(m.carbs),fat:String(m.fat)});open('manual');}else open('amount');};
 const enterManual=()=>{setDraft(blank());setManual(manualBlank);open('manual');};
 const setAmount=(i:number,value:string)=>setDraft(d=>({...d,amounts:d.amounts.map((v,j)=>i===j?value:v)}));
 const toggleTag=(t:Timing)=>setDraft(d=>({...d,timing:d.timing===t?'No tag':t}));
 const selectDay=(d:string)=>{if(d<'2000-01-01')return;setSelectedDay(d>=today?null:d);setFlash(null);setError('');};
 const simulate=()=>{setDemoDay(d=>d?null:moveDay(wallDay,1));setSelectedDay(null);setFlash(null);setError('');};
 async function write(next:Log,success:string,end=false,undo?:string){if(locked.current)return;locked.current=true;setBusy(true);setError('');try{const ok=commit?await commit(next,log):(setLocal(next),true);if(!ok){setError('Not saved. Check your connection or reload before retrying.');return;}if(end)close();setFlash({text:success,undo});}catch{setError('Not saved. Try again.');}finally{locked.current=false;setBusy(false);}}
 function add(m:Meal,t:Timing='No tag',id?:string){const targetDay=id?log.entries.find(e=>e.id===id)?.day:mode?entryDay.current:freshDay();if(!targetDay)return;const row:Entry={...m,id:id??newId(),day:targetDay,timing:t};void write({...log,entries:id?log.entries.map(e=>e.id===id?row:e):[row,...log.entries]},id?'Updated':`${m.name} logged`,!!mode,id?undefined:row.id);}
 function saveEntry(){if(!complete)return;const name=draft.name.trim()||actualParts.map(p=>p.food.name).slice(0,2).join(' + ').slice(0,160);add({id:draft.id??'entry',name,parts:actualParts},draft.timing,draft.id);}
 function storeUsual(){if(!complete)return;const name=draft.name.trim();if(!name){setNameMeal(true);return;}const meal:Meal={id:newId(),name,parts:actualParts};void write({...log,saved:[meal,...log.saved.filter(x=>x.name.toLowerCase()!==name.toLowerCase())].slice(0,30)},`${name} saved to usuals`,true);}
 function makeCustom(){const name=custom.name.trim();const values={kcal:n(custom.kcal),protein:n(custom.protein),carbs:n(custom.carbs),fat:n(custom.fat)};if(!name||!valid(n(custom.base))||!(keys.every(k=>Number.isFinite(values[k])&&values[k]>=0&&values[k]<=4000))){setError('Enter a food name, label serving and all four label values. Enter zero where the label shows zero.');return;}choose({food:{id:newId(),name,unit:custom.unit,base:n(custom.base),values,detail:'From your package label'},amount:n(custom.base)});}
 const manualValues={kcal:n(manual.kcal),protein:n(manual.protein),carbs:n(manual.carbs),fat:n(manual.fat)};
 const manualReady=!!manual.name.trim()&&keys.every(k=>Number.isFinite(manualValues[k])&&manualValues[k]>=0&&manualValues[k]<=macroLimit(k));
 function saveManual(){if(!manualReady||busy)return;const name=manual.name.trim();const part:Part={food:{id:manualPart(draft.parts)?.food.id??`manual-${newId()}`,name,unit:'serve',base:1,values:manualValues,detail:'Entered manually'},amount:1};add({id:draft.id??'entry',name,parts:[part]},draft.timing,draft.id);}
 const isToday=day===today;
 return <div className="sf-food">
   <div className="sf-top"><div><p className="sf-label">NUTRITION</p><h1>Food<span>.</span></h1></div>{preview&&<span className="sf-mode">PREVIEW</span>}</div>
   {!mode&&loadFailure&&<p className="sf-error" role="alert">{loadFailure} <button className="sf-text" type="button" onClick={refresh}>Retry</button></p>}
   {!mode&&awaiting&&!loadFailure&&<p className="sf-blank" role="status">Loading your food diary…</p>}
   {!mode&&!awaiting&&!loadFailure&&<><section className="sf-day-card" aria-label="Daily nutrition totals"><div className="sf-day-head"><div><h2>{isToday?'Today':niceDay(day)}</h2><p>{isToday?`${niceDay(day)} · Sydney`:'Day summary · Sydney'}</p></div><div className="sf-dates"><button type="button" aria-label="Previous day" onClick={()=>selectDay(moveDay(day,-1))} disabled={busy||day<='2000-01-01'}><FoodIcon name="left"/></button><button type="button" aria-label="Next day" onClick={()=>selectDay(moveDay(day,1))} disabled={busy||isToday}><FoodIcon name="right"/></button></div></div>{macro(daily)}{!isToday&&<div className="sf-day-tools"><label>Jump to date<input type="date" aria-label="Jump to food diary date" value={day} max={today} min="2000-01-01" onChange={e=>{const value=e.target.value;if(/^\d{4}-\d{2}-\d{2}$/.test(value)&&value>='2000-01-01'&&value<=today)selectDay(value);}}/></label><button className="sf-text" type="button" onClick={()=>selectDay(today)}>Back to today</button></div>}</section>
   {isToday&&prev.rows.length>0&&<button type="button" className="sf-history" onClick={()=>selectDay(previous)} aria-label={`View ${niceDay(previous)} day summary`}><span><b>Yesterday</b><small>{niceDay(previous)} · {prev.rows.length} {prev.rows.length===1?'entry':'entries'}</small></span><span><b>{display(prev.totals.kcal)} kcal</b><FoodIcon name="right" size={16}/></span></button>}
   <div className="sf-layout"><div>
    <section aria-label="Add to diary" className="sf-launch"><button className="sf-primary" type="button" onClick={enterPick}><FoodIcon name="plus" size={21}/> {isToday?'Add food':`Add food to ${niceDay(day)}`}</button><button className="sf-manual-launch" type="button" onClick={enterManual}><FoodIcon name="edit" size={17}/> Log meal manually</button><div className="sf-chips" aria-label="Ingredient shortcuts">{shortcuts.map(p=><button key={p.food.id} aria-label={`Choose ${p.food.name}`} type="button" onClick={()=>{setDraft(take(simple(p)));open('amount');}}>{p.food.id==='F002804'?'Chicken thigh':p.food.id==='F003721'?'Eggs':p.food.id==='F006143'?'Oats':p.food.name}</button>)}</div></section>
    {flash&&<div className="sf-flash" role="status"><FoodIcon name="check" size={16}/><span>{flash.text}</span>{flash.undo&&<button type="button" onClick={()=>void write({...log,entries:log.entries.filter(e=>e.id!==flash.undo)},'Undone')} disabled={busy}>Undo</button>}</div>}
    {error&&!mode&&<p role="alert" className="sf-error">{error}</p>}
    <section className="sf-diary" aria-label="Food diary"><div className="sf-heading"><h2>Food diary</h2><span>{shown.length} {shown.length===1?'entry':'entries'}</span></div>
    {shown.length?<ul className="sf-rows">{shown.map(e=><li key={e.id}><button type="button" className="sf-mainrow" aria-label={`Edit ${e.name}`} onClick={()=>enterAmount(e,e)}><span><b>{e.name}</b><small>{manualPart(e.parts)?'Manual entry':e.parts.length>1?`${e.parts.length} ingredients`:`${portion(e.parts[0])}${e.parts[0].food.brand?` · ${brandName[e.parts[0].food.brand]}`:''}`}{e.timing&&e.timing!=='No tag'&&<> <i className={`sf-${timingStyle(e.timing)}`}>{e.timing}</i></>}</small></span><span className="sf-end"><b>{kcal(e.parts)}</b><FoodIcon name="right" size={16}/></span></button></li>)}</ul>:<div className="sf-blank">Nothing logged {isToday?'yet':'for this day'}.</div>}</section>
   </div><section className="sf-repeat" aria-label="Repeat a usual meal"><div className="sf-heading"><h2>Your usuals</h2>{allUsuals.length>3&&<button type="button" className="sf-text" onClick={()=>setMore(x=>!x)} aria-expanded={more}>{more?'Show less':'See all'}</button>}</div><ul className="sf-rows">{(more?allUsuals:allUsuals.slice(0,3)).map(m=><li className="sf-two" key={m.id}><button className="sf-mainrow" aria-label={`Adjust ${m.name}`} type="button" onClick={()=>enterAmount(m)}><span><b>{m.name}</b><small>{kcal(m.parts)} · {display(sum(m.parts).protein,1)} g protein</small></span></button><button type="button" className="sf-plus" aria-label={`Quick log ${m.name}`} onClick={()=>add(m)} disabled={busy}><FoodIcon name="plus" size={19}/></button></li>)}</ul></section></div>
   <footer className="sf-footer"><span>Sydney midnight starts a new day. {preview?'Preview entries reset on refresh. ':''}{cap}</span>{preview&&<button type="button" className="sf-text" aria-pressed={!!demoDay} onClick={simulate}>{demoDay?'End midnight demo':'Try midnight rollover'}</button>}</footer></>}
   {mode&&<section className="sf-dialog" aria-labelledby="sf-dialog-title" onKeyDown={ev=>{if(ev.key==='Escape'&&!busy)close();}}><div className="sf-sheet"><div className="sf-sheet-head"><div>{mode==='amount'&&<p className="sf-label">{draft.id?'EDIT ENTRY':draft.parts.length>1?'BUILD A MEAL':draft.parts[0]?.food.brand?brandName[draft.parts[0].food.brand]:'WEIGHT OR VOLUME'}</p>}<h2 id="sf-dialog-title" ref={editorHeading} tabIndex={-1}>{mode==='pick'?'Pick an ingredient':mode==='chains'?'Fast food chains':mode==='new'?'Custom food':mode==='manual'?(draft.id?'Edit manual meal':'Log meal manually'):draft.name||'Your meal'}</h2></div><button className="sf-iconbtn" type="button" aria-label="Close food editor" onClick={close} disabled={busy}><FoodIcon name="close"/></button></div>
    {mode==='pick'&&<><label className="sf-search"><FoodIcon name="search"/><input ref={search} type="search" aria-label="Search foods or chains" placeholder="Search foods or chains" value={query} onChange={e=>setQuery(e.target.value)}/></label>
     {!!draft.parts.length&&<button className="sf-text" type="button" onClick={()=>open('amount')}>Back to {draft.parts.length===1?'your ingredient':'your meal'} ({draft.parts.length})</button>}
     {!query.trim()&&<button className="sf-chain-link" type="button" onClick={()=>{setChain('all');open('chains');}}><FoodIcon name="food" size={17}/><span>Fast food chains</span><FoodIcon name="right" size={16}/></button>}
     <p className="sf-label sf-library-label">{query.trim()?'MATCHES':starters.some(p=>recent.includes(p))?'RECENT & STARTERS':'STARTER FOODS'}</p>
     <ul className="sf-rows sf-picker-list">{library.map(p=>pickerRow(p,choose))}</ul>{!library.length&&<p className="sf-blank">No matching food.</p>}
     <button type="button" className="sf-ghost" onClick={()=>{setCustom(options);open('new');}}><FoodIcon name="plus" size={16}/> Create from a label</button>
    </>}
    {mode==='chains'&&<>
     <button className="sf-text sf-chain-back" type="button" onClick={()=>open('pick')}><FoodIcon name="left" size={15}/> Back to ingredients</button>
     <div className="sf-chain-filters" aria-label="Choose a chain">{(['mcd','hj'] as const).map(key=><button key={key} type="button" className="sf-chip" aria-pressed={chain===key} onClick={()=>setChain(key)}>{brandName[key]}</button>)}</div>
     {chain==='all'?<p className="sf-blank">Choose a chain to see its menu items.</p>:<><p className="sf-label sf-library-label">AUSTRALIAN MENU · {chainItems.length} ITEMS</p><ul className="sf-rows sf-picker-list">{chainItems.map(p=>pickerRow(p,choose))}</ul></>}
    </>}
    {mode==='new'&&<><div className="sf-form"><label>Food name<input maxLength={72} value={custom.name} onChange={e=>setCustom({...custom,name:e.target.value})}/></label><div><label>Label serving<input inputMode="decimal" value={custom.base} onChange={e=>setCustom({...custom,base:e.target.value})}/></label><label>Unit<select value={custom.unit} onChange={e=>setCustom({...custom,unit:e.target.value as Food['unit']})}><option>g</option><option>mL</option></select></label></div><div className="sf-form-grid">{keys.map((k,i)=><label key={k}>{i?`${names[i]} (g)`:'Calories (kcal)'}<input maxLength={8} inputMode="decimal" value={custom[k]} onChange={e=>setCustom({...custom,[k]:e.target.value})}/></label>)}</div></div><button className="sf-primary" type="button" onClick={makeCustom}>Set portion</button><button className="sf-text" type="button" onClick={()=>open('pick')}>Back to ingredients</button></>}
    {mode==='manual'&&<>
     {entryDay.current!==today&&<p className="sf-entry-day">Logging for {niceDay(entryDay.current)}</p>}
     <p className="sf-manual-hint">Enter the totals for the meal you ate. No ingredients or weights needed.</p>
     <div className="sf-form" onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();saveManual();}}}>
      <label>Meal name<input maxLength={72} placeholder="e.g. Chicken ramen" value={manual.name} onChange={e=>setManual({...manual,name:e.target.value})}/></label>
      <div className="sf-form-grid">{keys.map((k,i)=><label key={k}>{i?`${names[i]} (g)`:'Calories (kcal)'}<input maxLength={8} inputMode="decimal" placeholder="0" value={manual[k]} onChange={e=>setManual({...manual,[k]:e.target.value})} aria-invalid={!!manual[k].trim()&&(!Number.isFinite(manualValues[k])||manualValues[k]<0||manualValues[k]>macroLimit(k))}/></label>)}</div>
      <p className="sf-manual-hint">Enter 0 if a value is zero.</p>
     </div>
     <fieldset className="sf-timing"><legend>Workout timing <span>Optional</span></legend><div>{timings.slice(1).map(t=><button className="sf-chip" type="button" key={t} aria-pressed={draft.timing===t} onClick={()=>toggleTag(t)}>{t}</button>)}</div></fieldset>
     <div className="sf-sheet-actions"><button type="button" className="sf-primary" disabled={!manualReady||busy} onClick={saveManual}>{draft.id?'Save changes':'Log meal'}</button>
      {draft.id&&<button className="sf-remove" type="button" disabled={busy} onClick={()=>{if(!askRemove){setAskRemove(true);return;}void write({...log,entries:log.entries.filter(x=>x.id!==draft.id)},'Entry removed',true);}}>{askRemove?'Confirm remove':'Remove entry'}</button>}
     </div>
    </>}
    {mode==='amount'&&<>
     {entryDay.current!==today&&<p className="sf-entry-day">Logging for {niceDay(entryDay.current)}</p>}
     {actualParts.map((p,i)=><div className="sf-part" key={`${p.food.id}:${i}`}><div><b>{draft.parts.length>1?p.food.name:p.food.unit==='g'?'Weight':p.food.unit==='mL'?'Volume':'Servings'}</b>{p.food.detail&&<small>{p.food.detail}</small>}</div><div className="sf-weight"><label><input ref={i===actualParts.length-1?weight:undefined} aria-label={`${p.food.name} amount in ${p.food.unit}`} inputMode="decimal" maxLength={8} value={draft.amounts[i]} onChange={e=>setAmount(i,e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!busy){e.preventDefault();saveEntry();}}}/><span>{p.food.unit==='serve'?'serves':p.food.unit}</span></label>{actualParts.length>1&&<button type="button" className="sf-iconbtn" aria-label={`Remove ingredient ${p.food.name}`} onClick={()=>setDraft(d=>({...d,parts:d.parts.filter((_,j)=>j!==i),amounts:d.amounts.filter((_,j)=>j!==i)}))}><FoodIcon name="close" size={16}/></button>}</div></div>)}
     {actualParts.length===1&&<div className="sf-weights" aria-label="Suggested portions">{(actualParts[0].food.unit==='mL'?[150,250,350]:actualParts[0].food.unit==='serve'?[.5,1,2]:[50,100,150]).map(v=><button key={v} className="sf-chip" type="button" aria-pressed={n(draft.amounts[0])===v} onClick={()=>setAmount(0,String(v))}>{v} {actualParts[0].food.unit==='serve'&&v>1?'serves':actualParts[0].food.unit}</button>)}</div>}
     {complete&&<div className="sf-sheet-totals" aria-label="Portion nutrition">{macro(actualParts)}</div>}
     <fieldset className="sf-timing"><legend>Workout timing <span>Optional</span></legend><div>{timings.slice(1).map(t=><button className="sf-chip" type="button" key={t} aria-pressed={draft.timing===t} onClick={()=>toggleTag(t)}>{t}</button>)}</div></fieldset>
     {nameMeal&&<label className="sf-name">Name this usual<input maxLength={72} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>}
     <div className="sf-sheet-actions"><button type="button" className="sf-primary" disabled={!complete||busy} onClick={saveEntry}>{draft.id?'Save changes':`Log ${actualParts.length>1?'meal':'food'}`}</button>
     {!draft.id?<div><button className="sf-text" type="button" disabled={!complete||busy||actualParts.length>=12} onClick={()=>{setQuery('');setChain('all');open('pick');}}>Add ingredient</button><button className="sf-text" type="button" disabled={!complete||busy} onClick={storeUsual}>Save as usual</button></div>:<button className="sf-remove" type="button" disabled={busy} onClick={()=>{if(!askRemove){setAskRemove(true);return;}void write({...log,entries:log.entries.filter(x=>x.id!==draft.id)},'Entry removed',true);}}>{askRemove?'Confirm remove':'Remove entry'}</button>}</div>
     <details className="sf-info"><summary>Nutrition sources</summary><ul>{actualParts.map((p,i)=><li key={`${p.food.id}:${i}`}>{p.food.source?<a href={p.food.source} target="_blank" rel="noreferrer">{p.food.name}</a>:p.food.name}</li>)}</ul><p>Log oils, sauces and extras separately.</p></details>
    </>}
    {error&&<p className="sf-error" role="alert">{error}</p>}
    </div></section>}
  </div>;
}
