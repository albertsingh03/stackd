import json,os
from playwright.sync_api import sync_playwright
ex=json.load(open(os.path.expanduser('~/private/stackd-phone-export-2026-12-03.json')))
ref=ex['privateReferences']
J="""async ([m,u,b])=>{const r=await fetch(u,{method:m,headers:{'content-type':'application/json'},body:b?JSON.stringify(b):undefined});let t=await r.text();try{t=JSON.parse(t)}catch(e){}return [r.status,t]}"""
with sync_playwright() as p:
    br=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); pg=br.new_page()
    pg.goto('http://localhost:5173/signin-with-chatgpt?return_to=/'); pg.wait_for_timeout(2000)
    def call(m,u,b=None): return pg.evaluate(J,[m,u,b])
    s,r=call('POST','/api/machines',{'action':'import','machines':ref['machines'],'photos':ref['photos'],'links':ref['exerciseMachines']})
    print('import',s,len(r['machines']),len(r['links']),[ (m['name'],m['hasPhoto']) for m in r['machines']])
    s,r2=call('POST','/api/machines',{'action':'import','machines':ref['machines'],'photos':ref['photos'],'links':ref['exerciseMachines']}); print('re-import idempotent',s,len(r2['machines']),len(r2['links']))
    mid=[m for m in r['machines'] if m['name']=='Double cable close'][0]
    print('similar new',call('PUT','/api/machines',{'name':'Double cable closed','gym':''})[:2])
    print('exact dupe typo',call('PUT','/api/machines',{'name':'Dumbell','gym':''})[0], call('PUT','/api/machines',{'name':'dumbbell','gym':''})[0])
    s,r3=call('PUT','/api/machines',{'id':mid['id'],'name':'Double cable (close grip)','gym':'Housed','description':'Two pulleys, handles close together','notes':'','revision':mid['revision']}); print('rename',s,[ (m['name'],m['gym'],m['description'],m['hasPhoto']) for m in r3['machines'] if m['id']==mid['id']])
    print('delete used',call('DELETE','/api/machines?id='+mid['id'])[:2])
    s,pl=call('POST','/api/exercises',{'action':'cleanup-plan'}); print('plan',s,json.dumps(pl['plan'])[:900])
    s,ap=call('POST','/api/exercises',{'action':'cleanup-apply'}); print('apply',s,[(e['name'],e['equipment']) for e in ap['exercises']][:14])
    s,pl2=call('POST','/api/exercises',{'action':'cleanup-plan'}); print('plan after',len(pl2['plan']['fill']),len(pl2['plan']['review']))
    s,wk=call('GET','/api/workouts'); done=[w for w in wk['workouts'] if w['completedAt']][0]
    done['exercises'][0]['sets'][0]['reps']='7'
    print('edit finished',call('PATCH','/api/workouts',done)[0], 'stale rev ->',call('PATCH','/api/workouts',done)[0])
    br.close()
