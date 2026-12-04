import sqlite3,glob,json,re,unicodedata
f=[x for x in glob.glob('.wrangler/state/v3/d1/miniflare-D1DatabaseObject/*.sqlite') if 'metadata' not in x][0]
c=sqlite3.connect(f)
def key(n):
    n=unicodedata.normalize('NFKD',n); n=''.join(ch for ch in n if not unicodedata.combining(ch)).lower()
    for a,b in [(r'\bdb\b','dumbbell'),(r'\bbb\b','barbell'),(r'\bdumbbells\b','dumbbell'),(r'\bbarbells\b','barbell'),(r'\bbicep\b','biceps'),(r'\btricep\b','triceps'),(r'pull[\s-]*ups?\b','pullup'),(r'push[\s-]*ups?\b','pushup'),(r'pull[\s-]*downs?\b','pulldown'),(r'bent[\s-]*over\b','bentover')]: n=re.sub(a,b,n)
    return ' '.join(sorted(re.sub(r'[^a-z0-9]+',' ',n).split()))
c.execute('delete from workouts'); c.execute('delete from exercise_catalog'); c.execute('delete from retired_workout_ids')
d=json.load(open('/tmp/stackd-backup-2026-12-03.json'))
seen={}
for w in d:
    for e in w['exercises']:
        if e.get('catalogId') and e['catalogId'] not in seen:
            seen[e['catalogId']]=e['name']
for i,n in seen.items():
    try: c.execute('insert into exercise_catalog (id,name,normalized_key) values(?,?,?)',(i,n,key(n)))
    except Exception as ex: print('dup',n,ex)
for w in d:
    c.execute('insert into workouts(id,name,started_at,completed_at,active_slot,revision,exercises,timer) values(?,?,?,?,?,?,?,?)',(w['id'],w['name'],w['startedAt'],w['completedAt'],None if w['completedAt'] else 1,w['revision'],json.dumps(w['exercises']),json.dumps(w.get('timer'))))
c.commit(); print(c.execute('select count(*) from workouts').fetchone(),c.execute('select count(*) from exercise_catalog').fetchone())
