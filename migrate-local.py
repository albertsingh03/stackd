import sqlite3,glob,os
f=[x for x in glob.glob('.wrangler/state/v3/d1/miniflare-D1DatabaseObject/*.sqlite') if 'metadata' not in x][0]
c=sqlite3.connect(f)
for m in sorted(glob.glob('drizzle/*.sql')):
    try: c.executescript(open(m).read().replace('--> statement-breakpoint',''))
    except Exception as e: print(m,e)
c.commit(); print(c.execute("select name from sqlite_master where type='table'").fetchall())
