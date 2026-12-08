#!/usr/bin/env python3
"""Repair a disposable copy only. No network, no production database writes."""
import sqlite3, pathlib, sys, os, hashlib, json
if len(sys.argv)!=2: sys.exit("Usage: python3 repair.py /root/intra-repair-XXXXXX/clone.sqlite")
src=pathlib.Path(sys.argv[1]).resolve(strict=True)
assert src.name=="clone.sqlite" and src.parent.parent==pathlib.Path("/root") and src.parent.name.startswith("intra-repair-"), "Refusing non-clone path"
assert src.is_file() and src.stat().st_nlink==1
dst=src.parent/"repaired.sqlite"
fd=os.open(dst,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600);os.close(fd)
a=sqlite3.connect(src.as_uri()+"?mode=ro",uri=True)
d=sqlite3.connect(dst)
a.backup(d)
a.close()
d.execute("PRAGMA foreign_keys=ON")
def q(sql,args=()): return d.execute(sql,args).fetchall()
def digest(sql):
 h=hashlib.sha256()
 for row in q(sql): h.update(repr(row).encode());h.update(b"\n")
 return h.hexdigest()
def fail(msg): raise RuntimeError(msg)
def integrity():
 if q("PRAGMA integrity_check")!=[("ok",)]: fail("Integrity check failed")
integrity()
from collections import Counter
viol=Counter((t,p) for t,r,p,f in q("PRAGMA foreign_key_check"))
expected={("vector_job_source","vector_job"):163,("vector_synthesis","vector_job"):5,("vector_usage","vector_job"):123}
if dict(viol)!=expected: fail("Unexpected FK violation profile: "+str(viol))
if q("SELECT count(*) FROM vector_stage_checkpoint")!=[(0,)]: fail("Checkpoint table not empty")
if q("SELECT count(*) FROM vector_checkpoint_dependency")!=[(0,)]: fail("Checkpoint dependencies not empty")
for t in ("vector_usage","vector_synthesis"):
 col=[r for r in q("PRAGMA table_info("+t+")") if r[1]=="job_id"]
 if len(col)!=1 or col[0][3]!=0: fail("job_id not nullable")
missing="job_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM vector_job j WHERE j.id=job_id)"
tables=[r[0] for r in q("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
def fp(t):
 cols=[r[1] for r in q('PRAGMA table_info("'+t.replace('"','""')+'")')]
 fields=','.join('"'+c.replace('"','""')+'"' for c in cols)
 return digest('SELECT '+fields+' FROM "'+t.replace('"','""')+'" ORDER BY '+fields)
changed={"vector_usage","vector_synthesis","vector_job_source"}
before={t:fp(t) for t in tables if t not in changed}
money="SELECT count(*),coalesce(sum(input_tokens),0),coalesce(sum(output_tokens),0),coalesce(sum(charged_micro),0) FROM vector_usage"
finance=q(money)
original={t:digest("SELECT * FROM "+t+" ORDER BY "+",".join(str(i+1) for i in range(len(q("PRAGMA table_info("+t+")"))))) for t in changed}
# Save every affected row in private archive tables, without active job foreign keys.
try:
 d.execute("BEGIN IMMEDIATE")
 for t in sorted(changed):
  archive="repair_archive_"+t
  d.execute("CREATE TABLE "+archive+" AS SELECT * FROM "+t+" WHERE "+missing)
  n=q("SELECT count(*) FROM "+archive)[0][0]
  if n!=expected[(t,"vector_job")]: fail("Archive count mismatch")
  if t=="vector_job_source":
   d.execute("DELETE FROM "+t+" WHERE "+missing)
  else:
   d.execute("UPDATE "+t+" SET job_id=NULL WHERE "+missing)
 # Verify full reconstructability, not just totals.
 for t,key in [("vector_usage","id"),("vector_synthesis","seed_version"),("vector_job_source",None)]:
  cols=[r[1] for r in q("PRAGMA table_info("+t+")")]
  if key is not None:
   if key not in cols: fail("Unexpected primary key")
   fields=",".join("a.job_id" if c=="job_id" else "v."+c for c in cols)
   # CASE preserves live job IDs for nonarchived rows.
   fields=",".join("CASE WHEN a."+key+" IS NOT NULL THEN a.job_id ELSE v.job_id END" if c=="job_id" else "v."+c for c in cols)
   sql="SELECT "+fields+" FROM "+t+" v LEFT JOIN repair_archive_"+t+" a ON a."+key+"=v."+key
  else: sql="SELECT * FROM "+t+" UNION ALL SELECT * FROM repair_archive_"+t
  sql+=" ORDER BY "+",".join(str(i+1) for i in range(len(cols)))
  if digest(sql)!=original[t]: fail("Historical reconstruction mismatch: "+t)
 if q(money)!=finance: fail("Financial mismatch")
 if any(fp(t)!=v for t,v in before.items()): fail("Unrelated table changed")
 integrity()
 if q("PRAGMA foreign_key_check"): fail("Foreign key violations remain")
 d.commit()
except BaseException:
 d.rollback()
 raise
print("REPAIR_CLONE PASS")
print("FK violations: 291 -> 0")
print("Archived rows: 291; no fabricated jobs")
print("Finance unchanged:",finance[0])
print("All original rows reconstructable; unrelated tables unchanged")
print("Candidate:",dst)
d.close()
