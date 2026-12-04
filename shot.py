import json,sys,time,subprocess,os,urllib.request
from playwright.sync_api import sync_playwright
out=sys.argv[1] if len(sys.argv)>1 else 'base'
os.makedirs(os.path.expanduser('~/shots'),exist_ok=True)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    c=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True)
    pg=c.new_page()
    pg.goto('http://localhost:5173/signin-with-chatgpt?return_to=/'); pg.wait_for_timeout(2500)
    if False:
        d=json.load(open('/tmp/stackd-backup-2026-12-03.json'))
        for w in d:
            w=dict(w); w['revision']=0
            r=pg.evaluate("""async w=>{const r=await fetch('/api/workouts',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(w)});return [r.status,(await r.text()).slice(0,200)]}""",w)
            print(w['name'],r)
        pg.goto('http://localhost:5173/'); pg.wait_for_timeout(2500)
    for name,sel in [('workout',None),('history','History'),('progress','Progress')]:
        if sel: pg.get_by_role('tab',name=sel).click(); pg.wait_for_timeout(1200)
        pg.screenshot(path=os.path.expanduser(f'~/shots/{out}-{name}.png'),full_page=False)
    b.close()
