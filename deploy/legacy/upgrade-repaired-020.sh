#!/usr/bin/env bash
# Pinned production upgrade with fresh orphan repair; restore Vector configuration only while paused.
set -Eeuo pipefail
umask 077
cd /opt/intra
export INTRA_DOMAIN=238807.msk.web.highserver.ru
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/opt/intra
export GIT_TERMINAL_PROMPT=0
target=e4c42162f592885adcf223f1bcb18c5c592cc76a
for cmd in docker git python3 curl flock tar sha256sum install; do command -v "$cmd" >/dev/null; done
exec 9>/root/.intra-deploy.lock
flock -n 9
[[ -z ${COMPOSE_FILE:-} && -z ${COMPOSE_PROJECT_NAME:-} ]]
[[ -f compose.yaml && -f compose.override.yaml && ! -L compose.override.yaml ]]
for f in compose.override.yml docker-compose.override.yml docker-compose.override.yaml; do [[ ! -e $f && ! -L $f ]]; done
b=$(mktemp -d /root/intra-upgrade-XXXXXX)
echo "Backup: $b"
id=$(basename "$b" | tr '[:upper:]' '[:lower:]')
newtag="intra-local:020-$id"
oldtag="intra-local:rollback-$id"
nd="$id-data"; nm="$id-media"
smoke="$id-smoke"
cid=intra-app-1
oldid=$(docker inspect -f '{{.Image}}' "$cid")
orig_tag=$(docker inspect -f '{{.Config.Image}}' "$cid")
project=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$cid")
[[ "$project" == intra && $(docker image inspect -f '{{.Id}}' "$orig_tag") == "$oldid" ]]
dc=(docker compose --project-directory /opt/intra -p "$project" -f /opt/intra/compose.yaml -f /opt/intra/compose.override.yaml)
[[ $(docker inspect -f '{{.State.Running}}' "$cid") == true ]]
docker inspect "$cid" > "$b/container.json"
cp -p compose.override.yaml "$b/old.override"
cp -p compose.yaml "$b/compose.yaml"
for f in .env .env.vector; do [[ ! -f $f ]] || cp -p "$f" "$b/$f"; done
"${dc[@]}" config --format json > "$b/old.json"
docker compose --project-directory /opt/intra -f compose.override.yaml config --no-consistency --format json > "$b/parsed.json"
data=$(docker inspect -f '{{range .Mounts}}{{if and (eq .Destination "/data") (eq .Type "volume")}}{{.Name}}{{end}}{{end}}' "$cid")
media=$(docker inspect -f '{{range .Mounts}}{{if and (eq .Destination "/media") (eq .Type "volume")}}{{.Name}}{{end}}{{end}}' "$cid")
[[ -n $data && -n $media && $data != "$media" ]]
for v in "$data" "$media"; do [[ $(docker ps --filter "volume=$v" --format '{{.ID}}' | wc -l) -eq 1 ]]; done
cat > "$b/pause.mjs" <<'JS'
import {DatabaseSync} from 'node:sqlite';
const d=new DatabaseSync('/data/intra.sqlite',{readOnly:true});
const s=d.prepare('SELECT paused FROM vector_settings WHERE id=1').get();
if(s?.paused!==1)throw Error('Pause Vector first');
for(const t of ['vector_job','vector_research'])if(d.prepare("SELECT 1 FROM "+t+" WHERE state='running' LIMIT 1").get())throw Error('Active Vector work');
const i=d.prepare('PRAGMA integrity_check').all();
if(i.length!==1||i[0].integrity_check!=='ok')throw Error('SQLite integrity failure');
const fk=d.prepare('PRAGMA foreign_key_check').all();
if(process.argv.includes('--known-orphans')){const counts={};for(const x of fk){if(x.parent!=='vector_job')throw Error('Unexpected parent');counts[x.table]=(counts[x.table]||0)+1}if(fk.length!==291||counts.vector_job_source!==163||counts.vector_synthesis!==5||counts.vector_usage!==123)throw Error('Unexpected orphan profile');console.log('KNOWN_ORPHANS PASS: 291')}else if(fk.length)throw Error('Foreign key violations remain');
d.close();console.log('PAUSE_AND_INTEGRITY PASS');
JS
docker exec -i "$cid" node --input-type=module - --known-orphans < "$b/pause.mjs"
[[ $(docker inspect -f '{{.Id}}' "$cid") == $(docker inspect -f '{{.Id}}' "$("${dc[@]}" ps -q app)") ]]
export BACKUP="$b" NEWTAG="$newtag" ND="$nd" NM="$nm" DATA="$data" MEDIA="$media"
python3 - <<'PY'
import os,json,pathlib
b=pathlib.Path(os.environ['BACKUP'])
load=lambda n:json.loads((b/n).read_text())
old=load('old.json'); o=load('container.json')[0]; obj=load('parsed.json'); obj.pop('name',None)
app=old['services']['app']
assert app['image']==o['Config']['Image']
actual={m['Destination']:m['Name'] for m in o['Mounts'] if m['Type']=='volume'}
assert len(o['Mounts'])==2 and actual=={'/data':os.environ['DATA'],'/media':os.environ['MEDIA']}
mounts={m['target']:m['source'] for m in app['volumes']}
assert set(mounts)=={'/data','/media'}
for dest,name in actual.items(): assert old['volumes'][mounts[dest]]['name']==name
env=dict(x.split('=',1) for x in o['Config']['Env'])
assert all(env.get(k)==str(v) for k,v in app['environment'].items() if v is not None), 'Current Compose environment differs from live'
assert env.get('INTRA_VECTOR_MONTHLY_RUB')=='2000'
assert env.get('INTRA_VECTOR_MODEL')=='gpt://b1gt118nbl2n11jejavi/glm-5.4'
assert env.get('INTRA_VECTOR_OUTPUT_TOKENS')=='3000'
assert env.get('INTRA_VECTOR_REASONING_EFFORT')=='medium'
assert env.get("INTRA_VECTOR_ENDPOINT")=="https://ai.api.cloud.yandex.net/v1/chat/completions"
assert env.get("INTRA_VECTOR_KEY_FILE")=="/data/vector-provider.key"
assert env.get("INTRA_VECTOR_INPUT_RUB_PER_MILLION")=="600" and env.get("INTRA_VECTOR_OUTPUT_RUB_PER_MILLION")=="1200"
# Other paid services were already disabled; voice worker ignores Vector pause.
assert not env.get("INTRA_SPEECHKIT_API_KEY") and not env.get("INTRA_EMBEDDING_ENDPOINT") and not env.get("INTRA_EMBEDDING_KEY"), "Other paid services active: refuse automatic unlock"
s=obj.setdefault('services',{}).setdefault('app',{}); s['image']=os.environ['NEWTAG']
# Existing mount aliases are retained, only their external volume names change.
for dest,k in [('/data','ND'),('/media','NM')]:
 obj.setdefault('volumes',{})[mounts[dest]]={'external':True,'name':os.environ[k]}
(b/'resume.override.json').write_text(json.dumps(obj,indent=2))
lock={'INTRA_VECTOR_ENDPOINT':'','INTRA_VECTOR_KEY':'','INTRA_VECTOR_KEY_FILE':'/nonexistent/intra-disabled.key','INTRA_EMBEDDING_ENDPOINT':'','INTRA_EMBEDDING_KEY':'','INTRA_SPEECHKIT_API_KEY':''}
s.setdefault('environment',{}).update(lock)
(b/'new.override.json').write_text(json.dumps(obj,indent=2))
PY
docker compose --project-directory /opt/intra -p "$project" -f compose.yaml -f "$b/new.override.json" config --format json > "$b/new.json"
docker compose --project-directory /opt/intra -p "$project" -f compose.yaml -f "$b/resume.override.json" config --format json > "$b/resume.json"
python3 - <<'PY'
import os,json,pathlib,copy
b=pathlib.Path(os.environ['BACKUP'])
load=lambda n:json.loads((b/n).read_text())
old=load('old.json'); resume=load('resume.json'); locked=load('new.json')
want=copy.deepcopy(old); want['services']['app']['image']=os.environ['NEWTAG']
for m in want['services']['app']['volumes']:
 want['volumes'][m['source']]={'external':True,'name':os.environ['ND' if m['target']=='/data' else 'NM']}
assert resume==want,'Unexpected Compose change; refusing deployment'
lock={'INTRA_VECTOR_ENDPOINT':'','INTRA_VECTOR_KEY':'','INTRA_VECTOR_KEY_FILE':'/nonexistent/intra-disabled.key','INTRA_EMBEDDING_ENDPOINT':'','INTRA_EMBEDDING_KEY':'','INTRA_SPEECHKIT_API_KEY':''}
want['services']['app']['environment'].update(lock)
assert locked==want,'Unexpected provider lock config'
print('COMPOSE_CONFIG PASS')
PY
git fetch origin stage-10.3/vector-reliability
git merge-base --is-ancestor "$target" FETCH_HEAD
repairblob=375c1ae1fbcdd56b8aa241892146dd40d717bec7
git cat-file blob "$repairblob" > "$b/repair.py"
[[ $(git hash-object "$b/repair.py") == "$repairblob" ]]
mkdir "$b/source"
git archive "$target" | tar -xf - -C "$b/source"
# Leave live checkout untouched; require matching Compose and reverse proxy definitions.
python3 - "$b/source/compose.yaml" <<'PYCOMPOSE'
import pathlib,sys
live=pathlib.Path("compose.yaml").read_bytes()
target=pathlib.Path(sys.argv[1]).read_bytes()
line=b"      INTRA_VECTOR_KEY_FILE: /data/vector-provider.key\n"
if live!=target:
    if target.count(line)!=1 or live!=target.replace(line,b"",1):
        raise SystemExit("Unexpected Compose difference; refusing cutover")
    print("KNOWN_COMPOSE_DIFF PASS: key path already validated in effective config")
PYCOMPOSE
cmp deploy/Caddyfile "$b/source/deploy/Caddyfile"
docker image tag "$oldid" "$oldtag"
# Conservative capacity check for archive + restored volumes + build headroom.
disk=$(df -PB1 "$b" | awk 'NR==2 {print $4}')
imagebytes=$(docker image inspect -f '{{.Size}}' "$oldid")
volbytes=$(docker exec -u 0 "$cid" du -sb /data /media | awk '{s+=$1} END{print s}')
[[ "$disk" -gt $((imagebytes + 2*volbytes + 3*1024*1024*1024)) ]] || { echo 'Insufficient free space; no cutover'; exit 2; }
docker image save -o "$b/old-image.tar" "$oldtag"
# Reuse the locally built image explicitly inspected by the owner; never pull it.
reuse=91d26c10425d
[[ $(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$reuse") == "$target" ]]
docker image tag "$reuse" "$newtag"
echo 'VERIFIED_LOCAL_IMAGE_REUSED'
newid=$(docker image inspect -f '{{.Id}}' "$newtag")
checkcode(){ "$@" node -e 'const fs=require("node:fs");const p="/app/build/server/chunks/engine.js";const s=fs.readFileSync(p,"utf8");const calls=[...s.matchAll(/structured\s*\(\s*extractionSchema\s*,\s*["\x27]extract["\x27]\s*,\s*/g)];if(calls.length!==1)throw Error("Unexpected Extract call count");const at=calls[0].index;const before=s.slice(Math.max(0,at-1600),at);const after=s.slice(at+calls[0][0].length,at+calls[0][0].length+450);if(!/for\s*\(const fragment of sources\)/.test(before)||!/const packetSources\s*=\s*\[fragment\]/.test(before)||!/^\{\s*question:\s*supplied\.question,\s*contextIncomplete:\s*supplied\.contextIncomplete,\s*sources:\s*providerSources\(packetSources\)\s*\}/.test(after)||!s.includes("vector_stage_checkpoint"))throw Error("Compiled packet structure mismatch");console.log("PACKET_CODE PASS")'; }
checkcode docker run --rm --network none --entrypoint /usr/bin/env "$newtag"
cat > "$b/schema.mjs" <<'JS'
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from '/app/scripts/database.mjs';
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const file='/data/intra.sqlite';
const phase=process.argv[2];
const names=readdirSync('/app/migrations').filter(x=>/^\d{3}-.+\.sql$/.test(x)).sort();
if(names.length!==20||!names[18].startsWith('019-')||!names[19].startsWith('020-'))throw Error('Unexpected target migrations');
const normalize=s=>String(s).replace(/\s+/g,' ').replace(/;\s*$/,'').trim();
const objects=d=>d.prepare("SELECT type,name,sql FROM sqlite_schema WHERE name LIKE 'vector_stage_checkpoint%' OR name LIKE 'vector_checkpoint_%' ORDER BY name").all().map(r=>[r.type,r.name,normalize(r.sql)]);
const verify=d=>{const i=d.prepare('PRAGMA integrity_check').all();if(i.length!==1||i[0].integrity_check!=='ok'||d.prepare('PRAGMA foreign_key_check').all().length)throw Error('SQLite integrity or FK failure');if(d.prepare('SELECT paused FROM vector_settings WHERE id=1').get()?.paused!==1)throw Error('Vector not paused')};
const fp=d=>{const out={};for(const t of ['entry','entry_version','section','task','material','knowledge_connection','vector_job','vector_job_source','vector_item','vector_version','vector_evidence','vector_dependency','vector_settings','vector_usage','repair_archive_vector_job_source','repair_archive_vector_synthesis','repair_archive_vector_usage']){const cols=d.prepare('PRAGMA table_info('+t+')').all().map(r=>'"'+r.name.replaceAll('"','""')+'"');if(!cols.length)throw Error('Missing table: '+t);const h=createHash('sha256');let n=0;for(const row of d.prepare('SELECT * FROM '+t+' ORDER BY '+cols.join(',')).iterate()){h.update(JSON.stringify(row,(_,v)=>typeof v==='bigint'?v.toString():v));n++}out[t]={n,sha:h.digest('hex')}}return out};
if(phase==='reference'){process.env.INTRA_DB='/tmp/reference.sqlite';const d=openDatabase();writeFileSync('/backup/schema.json',JSON.stringify(objects(d)));d.close();console.log('REFERENCE_SCHEMA PASS');process.exit(0)}
let d=new DatabaseSync(file,{readOnly:phase!=='migrate'});
verify(d);
const ledger=()=>d.prepare('SELECT name FROM migration ORDER BY name').all().map(r=>r.name);
let before=ledger();
if(before.length<18||before.length>20||before.some((n,i)=>n!==names[i]))throw Error('Unexpected migration ledger');
if(phase==='before'){writeFileSync('/backup/before.json',JSON.stringify(fp(d)));console.log('ORIGINAL_DB PASS ledger='+before.length);d.close();process.exit(0)}
const original=JSON.parse(readFileSync('/backup/before.json','utf8'));
const same=()=>{if(JSON.stringify(fp(d))!==JSON.stringify(original))throw Error('Business data changed');};
same();
const expected=JSON.parse(readFileSync('/backup/schema.json','utf8'));
if(phase==='migrate'){
 const current=objects(d);
 if(JSON.stringify(current)===JSON.stringify(expected)){
  // Manual 019/020 application is recognized only if every target object is identical.
  if(before.length<20){d.exec('BEGIN IMMEDIATE');try{for(const n of names.slice(before.length))d.prepare('INSERT INTO migration VALUES (?)').run(n);d.exec('COMMIT')}catch(e){d.exec('ROLLBACK');throw e}console.log('MANUAL_SCHEMA_LEDGER_RECONCILED_ON_CLONE')}
 }else if(before.length!==18||current.length!==0){throw Error('Partial or different checkpoint schema; refusing migration')}
 d.close();process.env.INTRA_DB=file;d=openDatabase();
}
verify(d);same();
if(JSON.stringify(ledger())!==JSON.stringify(names)||JSON.stringify(objects(d))!==JSON.stringify(expected))throw Error('Target schema mismatch');
console.log('TARGET_SCHEMA_AND_DATA PASS');d.close();
JS
# Reference build verifies exact expected schema without network or production mounts.
docker run --rm --network none --user 0 --mount "type=bind,source=$b,target=/backup" --entrypoint node "$newtag" /backup/schema.mjs reference
# Stop traffic before snapshot. All writes until this point stay in the original volumes.
stopped=0; exposed=0
health(){ for i in $(seq 1 60); do if docker exec "$1" node -e "fetch('http://127.0.0.1:3000/login').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))" >/dev/null 2>&1; then return 0; fi; sleep 2; done; return 1; }
https(){ for i in $(seq 1 30); do if curl -fsS --max-time 10 "https://$INTRA_DOMAIN/login" -o /dev/null; then return 0; fi; sleep 2; done; return 1; }
rollback(){ rc=$?; trap - EXIT INT TERM; set +e; docker rm -f "$smoke" >/dev/null 2>&1; if ((rc!=0 && stopped==1 && exposed==0)); then
 echo 'PRE-EXPOSURE FAILURE: restoring original image/config/volumes'
 "${dc[@]}" stop caddy app >/dev/null 2>&1
 cp -p "$b/old.override" compose.override.yaml || exit 1
 "${dc[@]}" up -d --no-build --pull never --no-deps --force-recreate app && health "$cid" && "${dc[@]}" up -d --no-build --pull never --no-deps caddy && https && echo 'ROLLBACK PASS' || echo 'ROLLBACK FAILED: manual intervention required'
 elif ((rc!=0 && exposed==1)); then echo 'PUBLIC TRAFFIC MAY HAVE RESUMED: no automatic rollback; retain new data'; fi; echo "Backup: $b"; exit "$rc"; }
trap rollback EXIT; trap 'exit 130' INT; trap 'exit 143' TERM
docker exec -i "$cid" node --input-type=module - --known-orphans < "$b/pause.mjs"
stopped=1
"${dc[@]}" stop caddy app
for v in "$data" "$media"; do [[ -z $(docker ps -q --filter "volume=$v") ]]; done
# Backup every byte of both stopped volumes, including any WAL and provider key.
for pair in "data:$data:$nd" "media:$media:$nm"; do
 IFS=: read -r label old new <<< "$pair"
 docker run --rm --network none --user 0 --mount "type=volume,source=$old,target=/source,readonly" --mount "type=bind,source=$b,target=/backup" --entrypoint sh "$oldtag" -ec 'tar -cpf "/backup/$1.tar" -C /source .; tar -tf "/backup/$1.tar" >/dev/null' sh "$label"
 if docker volume inspect "$new" >/dev/null 2>&1; then echo EXISTING_CLONE_VOLUME; exit 2; fi
 docker volume create "$new" >/dev/null
 docker run --rm --network none --user 0 --mount "type=volume,source=$new,target=/restore" --mount "type=bind,source=$b,target=/backup,readonly" --entrypoint sh "$oldtag" -ec 'tar -xpf "/backup/$1.tar" -C /restore; tar -df "/backup/$1.tar" -C /restore' sh "$label"
done
(cd "$b"; sha256sum old-image.tar data.tar media.tar old.override schema.json > SHA256SUMS; sha256sum -c SHA256SUMS)
# Fresh consistent SQLite backup from the restored offline clone, not the earlier rehearsal.
repairdir=$(mktemp -d /root/intra-repair-XXXXXX)
echo "Fresh repair directory: $repairdir"
clonepath=$(docker volume inspect -f '{{.Mountpoint}}' "$nd")
[[ $(docker volume inspect -f '{{.Driver}}' "$nd") == local ]]
[[ -n "$clonepath" && -f "$clonepath/intra.sqlite" ]]
[[ "$clonepath" != "$(docker volume inspect -f '{{.Mountpoint}}' "$data")" ]]
[[ -z $(docker ps -q --filter "volume=$nd") ]]
python3 - "$clonepath/intra.sqlite" "$repairdir/clone.sqlite" <<'PY'
import sqlite3,sys,pathlib
src=sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True)
dst=sqlite3.connect(sys.argv[2])
src.backup(dst); dst.close(); src.close()
PY
python3 "$b/repair.py" "$repairdir/clone.sqlite"
# Move only the offline candidate's original DB/WAL aside; original volume and tar stay intact.
mkdir "$repairdir/candidate-original"
uid=$(stat -c %u "$clonepath/intra.sqlite"); gid=$(stat -c %g "$clonepath/intra.sqlite")
mode=$(stat -c %a "$clonepath/intra.sqlite")
for f in intra.sqlite intra.sqlite-wal intra.sqlite-shm; do
 if [[ -e "$clonepath/$f" ]]; then mv "$clonepath/$f" "$repairdir/candidate-original/$f"; fi
done
# Backup repaired DB through SQLite rather than assuming journal state.
python3 - "$repairdir/repaired.sqlite" "$clonepath/intra.sqlite" <<'PY'
import sqlite3,sys,pathlib
src=sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True)
dst=sqlite3.connect(sys.argv[2])
src.backup(dst); dst.close(); src.close()
PY
chown "$uid:$gid" "$clonepath/intra.sqlite"; chmod "$mode" "$clonepath/intra.sqlite"
echo 'FRESH_REPAIR PASS'

# Read baseline from the restored clone, which was byte-compared against its archive.
# Schema files writable only by root; run read/migrate via root then restore DB ownership.
docker run --rm --network none --user 0 --mount "type=volume,source=$nd,target=/data" --mount "type=bind,source=$b,target=/backup" --entrypoint node "$newtag" /backup/schema.mjs before
docker run --rm --network none --user 0 --mount "type=volume,source=$nd,target=/data" --mount "type=bind,source=$b,target=/backup,readonly" --entrypoint node "$newtag" /backup/schema.mjs migrate
docker run --rm --network none --user 0 --mount "type=volume,source=$nd,target=/data" --entrypoint sh "$newtag" -ec 'chown node:node /data/intra.sqlite; for f in /data/intra.sqlite-wal /data/intra.sqlite-shm; do if test -e "$f"; then chown node:node "$f"; fi; done'
locks=(-e INTRA_VECTOR_ENDPOINT= -e INTRA_VECTOR_KEY= -e INTRA_VECTOR_KEY_FILE=/nonexistent/intra-disabled.key -e INTRA_EMBEDDING_ENDPOINT= -e INTRA_EMBEDDING_KEY= -e INTRA_SPEECHKIT_API_KEY=)
docker run -d --name "$smoke" --network none "${locks[@]}" -e "ORIGIN=https://$INTRA_DOMAIN" --mount "type=volume,source=$nd,target=/data" --mount "type=volume,source=$nm,target=/media" "$newtag" >/dev/null
health "$smoke"; checkcode docker exec "$smoke"
docker stop "$smoke" >/dev/null; docker rm "$smoke" >/dev/null
docker run --rm --network none --user 0 --mount "type=volume,source=$nd,target=/data" --mount "type=bind,source=$b,target=/backup,readonly" --entrypoint node "$newtag" /backup/schema.mjs after
cp "$b/new.override.json" compose.override.yaml
"${dc[@]}" up -d --no-build --pull never --no-deps --force-recreate app
health "$cid"; checkcode docker exec "$cid"
[[ $(docker inspect -f '{{.Image}}' "$cid") == "$newid" ]]
[[ $(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$cid") == "$target" ]]
docker inspect "$cid" | python3 -c 'import json,sys,os; c=json.load(sys.stdin)[0]; m={v["Destination"]:v["Name"] for v in c["Mounts"] if v["Type"]=="volume"}; assert m=={"/data":os.environ["ND"],"/media":os.environ["NM"]}; e=dict(x.split("=",1) for x in c["Config"]["Env"]); assert all(e.get(k)=="" for k in ("INTRA_VECTOR_ENDPOINT","INTRA_VECTOR_KEY","INTRA_EMBEDDING_ENDPOINT","INTRA_EMBEDDING_KEY","INTRA_SPEECHKIT_API_KEY")); assert e["INTRA_VECTOR_KEY_FILE"]=="/nonexistent/intra-disabled.key"; print("RUNNING_CONFIG PASS")'
docker exec -i "$cid" node --input-type=module < "$b/pause.mjs"
# Restore original Vector connection only after locked smoke and live checks. Caddy is still stopped.
# Pause is retained, SpeechKit/embedding remain disabled exactly as before.
cp "$b/resume.override.json" compose.override.yaml
"${dc[@]}" up -d --no-build --pull never --no-deps --force-recreate app
health "$cid"; checkcode docker exec "$cid"
[[ $(docker inspect -f '{{.Image}}' "$cid") == "$newid" ]]
docker exec -i "$cid" node --input-type=module < "$b/pause.mjs"
docker inspect "$cid" | python3 -c 'import json,sys,os; c=json.load(sys.stdin)[0]; old=json.load(open(os.path.join(os.environ["BACKUP"],"container.json")))[0]; env=lambda x:dict(v.split("=",1) for v in x["Config"]["Env"]); e=env(c); prev=env(old); assert all(e.get(k)==v for k,v in prev.items() if k.startswith("INTRA_") or k=="ORIGIN"); assert not e.get("INTRA_SPEECHKIT_API_KEY") and not e.get("INTRA_EMBEDDING_ENDPOINT") and not e.get("INTRA_EMBEDDING_KEY"); assert {m["Destination"]:m["Name"] for m in c["Mounts"] if m["Type"]=="volume"}=={"/data":os.environ["ND"],"/media":os.environ["NM"]}; print("VECTOR_CONFIG_RESTORED_PAUSED PASS")'
# No automatic rollback once traffic could reach the new app.
exposed=1
"${dc[@]}" up -d --no-build --pull never --no-deps caddy
https
echo "CUTOVER PASS: $target"
echo "Old volumes retained: $data $media"
echo "New volumes: $nd $nm"
echo "Vector connection restored; processing paused. Other paid services remain as before."
echo "Check authenticated UI; do not resume processing or retry Vector yet."
