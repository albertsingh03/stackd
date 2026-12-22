import { database } from '@/db/raw';
import { authenticatedOwner, unauthorized } from '@/lib/owner';
import { parseFoodWrite, validFoodKey } from '@/lib/food-documents';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const keyFrom=(r:Request)=>new URL(r.url).searchParams.get('key')??'';
type Doc={body:string;revision:number};
export async function GET(request:Request){
 const owner=authenticatedOwner(request);if(!owner)return unauthorized();
 const key=keyFrom(request);if(!validFoodKey(key))return json({error:'Choose a valid Sydney diary date.'},400);
 try{
  const found=await database().prepare('SELECT revision, body FROM food_diary_documents WHERE owner_id = ? AND document_key = ?').bind(owner,key).first<Doc>();
  return json(found?{revision:found.revision,rows:JSON.parse(found.body)}:{revision:0,rows:[]});
 }catch{return json({error:'Could not load your food diary. Try again.'},503);}
}
export async function PUT(request:Request){
 const owner=authenticatedOwner(request);if(!owner)return unauthorized();
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Request origin was not accepted.'},403);
 const key=keyFrom(request);if(!validFoodKey(key))return json({error:'Choose a valid Sydney diary date.'},400);
 if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'Expected JSON.'},415);
 try{
  const raw=await request.text();if(raw.length>600_000)return json({error:'This diary day is too large to save.'},413);
  let body:unknown;try{body=JSON.parse(raw);}catch{return json({error:'Invalid food diary data.'},400);}
  const parsed=parseFoodWrite(key,body);if(!parsed.success)return json({error:'Check the portions and number of entries.'},400);
  const {revision,rows}=parsed.data,stored=JSON.stringify(rows),db=database();
  const saved=revision===0
   ?await db.prepare('INSERT INTO food_diary_documents (owner_id,document_key,revision,body) VALUES (?, ?, 1, ?) ON CONFLICT(owner_id,document_key) DO NOTHING RETURNING revision').bind(owner,key,stored).first<{revision:number}>()
   :await db.prepare('UPDATE food_diary_documents SET revision = revision + 1, body = ? WHERE owner_id = ? AND document_key = ? AND revision = ? RETURNING revision').bind(stored,owner,key,revision).first<{revision:number}>();
  if(saved)return json({revision:saved.revision,rows});
  const current=await db.prepare('SELECT revision, body FROM food_diary_documents WHERE owner_id = ? AND document_key = ?').bind(owner,key).first<Doc>();
  if(current&&current.revision===revision+1&&current.body===stored)return json({revision:current.revision,rows});
  return json({error:'This diary changed elsewhere. Reopen Food to load the latest entries.'},409);
 }catch{return json({error:'Not saved. Check your connection and try again.'},503);}
}
