#!/usr/bin/env bash
# Phase 03.2A: pinned upgrade on cloned volumes, preserve existing trial and usage.
set -Eeuo pipefail
umask 077
cd /opt/intra
export INTRA_DOMAIN=238807.msk.web.highserver.ru
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/opt/intra
export GIT_TERMINAL_PROMPT=0
target=ef65fb89f36e41e5c6621b0f95cc26620d59c8c4
for cmd in docker git python3 curl flock tar sha256sum install; do command -v "$cmd" >/dev/null; done
exec 9>/root/.intra-deploy.lock
flock -n 9
[[ -z ${COMPOSE_FILE:-} && -z ${COMPOSE_PROJECT_NAME:-} ]]
[[ -f compose.yaml && -f compose.override.yaml && ! -L compose.override.yaml ]]
for f in compose.override.yml docker-compose.override.yml docker-compose.override.yaml; do [[ ! -e $f && ! -L $f ]]; done
b=$(mktemp -d /root/intra-upgrade-XXXXXX)
echo "Backup: $b"
id=$(basename "$b" | tr '[:upper:]' '[:lower:]')
newtag="intra-local:032a-$id"
oldtag="intra-local:rollback-$id"
nd="$id-data"; nm="$id-media"
smoke="$id-smoke"
cid=intra-app-1
oldid=$(docker inspect -f '{{.Image}}' "$cid")
[[ $(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$cid") == 2e25ec0d1eaa18313b12b7778cd240ae01ad5a6f ]]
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
if(fk.length)throw Error('Foreign key violations remain');
d.close();console.log('PAUSE_AND_INTEGRITY PASS');
JS
docker exec -i "$cid" node --input-type=module - < "$b/pause.mjs"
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
assert env.get('INTRA_VECTOR_CONTROLLED')=='1'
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
s.setdefault('environment',{})['INTRA_VECTOR_CONTROLLED']='1'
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
want['services']['app']['environment']['INTRA_VECTOR_CONTROLLED']='1'
for m in want['services']['app']['volumes']:
 want['volumes'][m['source']]={'external':True,'name':os.environ['ND' if m['target']=='/data' else 'NM']}
assert resume==want,'Unexpected Compose change; refusing deployment'
lock={'INTRA_VECTOR_ENDPOINT':'','INTRA_VECTOR_KEY':'','INTRA_VECTOR_KEY_FILE':'/nonexistent/intra-disabled.key','INTRA_EMBEDDING_ENDPOINT':'','INTRA_EMBEDDING_KEY':'','INTRA_SPEECHKIT_API_KEY':''}
want['services']['app']['environment'].update(lock)
assert locked==want,'Unexpected provider lock config'
print('COMPOSE_CONFIG PASS')
PY
git fetch origin stage-03/controlled-memory
git merge-base --is-ancestor "$target" FETCH_HEAD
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
docker build --label "org.opencontainers.image.revision=$target" -t "$newtag" "$b/source"
[[ $(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$newtag") == "$target" ]]
echo 'PINNED_BUILD PASS'
newid=$(docker image inspect -f '{{.Id}}' "$newtag")
checkcode(){ "$@" node -e 'const fs=require("node:fs");const path="/app/build/server";const files=fs.readdirSync(path,{recursive:true}).filter(x=>x.endsWith(".js"));const code=files.map(x=>fs.readFileSync(path+"/"+x,"utf8")).join("\n");for(const token of ["INTRA_VECTOR_CONTROLLED","vector_control_trial","vector_control_daily_source","hypothesisStatus","unconfirmed","startTrial","targeted","expanded","singleEligible"])if(!code.includes(token))throw Error("Missing compiled control feature: "+token);if(!/\b(?:20000000|2e\+?7)\b/i.test(code)||!/\b(?:500000000|5e\+?8)\b/i.test(code))throw Error("Missing compiled budget constants");console.log("CONTROLLED_CODE PASS")'; }
checkcode docker run --rm --network none --entrypoint /usr/bin/env "$newtag"
cat > "$b/schema.mjs" <<'JS'
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from '/app/scripts/database.mjs';
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const file='/data/intra.sqlite', phase=process.argv[2];
const names=readdirSync('/app/migrations').filter(x=>/^\d{3}-.+\.sql$/.test(x)).sort();
if(names.length!==21||names[20]!=='021-vector-controlled-trial.sql')throw Error('Unexpected migration list');
const norm=s=>String(s).replace(/\s+/g,' ').replace(/;\s*$/,'').trim();
const objects=d=>d.prepare("SELECT type,name,sql FROM sqlite_schema WHERE name LIKE 'vector_control_%' ORDER BY name").all().map(r=>[r.type,r.name,norm(r.sql)]);
const verify=d=>{const i=d.prepare('PRAGMA integrity_check').all();if(i.length!==1||i[0].integrity_check!=='ok'||d.prepare('PRAGMA foreign_key_check').all().length)throw Error('SQLite integrity or FK failure');if(d.prepare('SELECT paused FROM vector_settings WHERE id=1').get()?.paused!==1)throw Error('Vector not paused');};
const fp=(d,tables)=>{const out={};for(const t of tables){const q='"'+t.replaceAll('"','""')+'"';const cols=d.prepare('PRAGMA table_info('+q+')').all().map(r=>'"'+r.name.replaceAll('"','""')+'"');if(!cols.length)throw Error('Missing table');const h=createHash('sha256');let n=0;for(const row of d.prepare('SELECT * FROM '+q+' ORDER BY '+cols.join(',')).iterate()){h.update(JSON.stringify(row,(_,v)=>typeof v==='bigint'?v.toString():v));n++}out[t]={n,sha:h.digest('hex')}}return out};
if(phase==='reference'){process.env.INTRA_DB='/tmp/reference.sqlite';const d=openDatabase();writeFileSync('/backup/schema.json',JSON.stringify(objects(d)));d.close();console.log('REFERENCE_SCHEMA PASS');process.exit(0)}
let d=new DatabaseSync(file,{readOnly:phase!=='migrate'});
verify(d);
const ledger=()=>d.prepare('SELECT name FROM migration ORDER BY name').all().map(r=>r.name);
if(phase==='before'){
 if(JSON.stringify(ledger())!==JSON.stringify(names)||JSON.stringify(objects(d))!==readFileSync('/backup/schema.json','utf8'))throw Error('Expected existing migration 021 and matching control tables');
 const tables=d.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='migration' ORDER BY name").all().map(r=>r.name);
 writeFileSync('/backup/before.json',JSON.stringify(fp(d,tables)));d.close();console.log('ORIGINAL_DB PASS ledger=21');process.exit(0);
}
const original=JSON.parse(readFileSync('/backup/before.json','utf8'));
const same=()=>{if(JSON.stringify(fp(d,Object.keys(original)))!==JSON.stringify(original))throw Error('Existing table data changed');};
const expected=JSON.parse(readFileSync('/backup/schema.json','utf8'));
if(phase==='migrate'){same();d.close();process.env.INTRA_DB=file;d=openDatabase();same();}
verify(d);
if(JSON.stringify(ledger())!==JSON.stringify(names)||JSON.stringify(objects(d))!==JSON.stringify(expected))throw Error('Target schema mismatch');
// Existing trial and quota are checked against the exact original table fingerprints.
// During server smoke, background push can update delivery state. Compare all existing business and billing tables.
if(phase==='after' || phase==='final'){
 const stable=Object.keys(original).filter(t=>!['session','push_attempt','vector_push_attempt','vector_attention_attempt','push_key','push_subscription'].includes(t));
 const actual=fp(d,stable);for(const t of stable)if(JSON.stringify(actual[t])!==JSON.stringify(original[t]))throw Error('Smoke changed table: '+t);
}
console.log('TARGET_SCHEMA_AND_DATA PASS');d.close();
JS
# Reference build verifies exact expected schema without network or production mounts.
docker run --rm --network none --user 0 --mount "type=bind,source=$b,target=/backup" --entrypoint node "$newtag" /backup/schema.mjs reference
# Verify the actual HTTP API with a synthetic session in an entirely separate disposable DB.
cat > "$b/api-test.mjs" <<'JS'
import {openDatabase} from '/app/scripts/database.mjs';
import {createHash,randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
const assert=(condition,label)=>{if(!condition)throw Error(label)};
const token=randomBytes(32).toString('hex'), now=Date.now();
let d=openDatabase();
d.exec('UPDATE vector_settings SET external=1,paused=1');
d.prepare('INSERT INTO session VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),now,now+600000);
d.close();
const origin='http://127.0.0.1:3000';
const child=spawn(process.execPath,['build'],{stdio:'ignore',env:{...process.env,ORIGIN:origin,HOST:'127.0.0.1'}});
try{
 let ready=false;
 for(let i=0;i<60;i++){try{if((await fetch(origin+'/login')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}
 assert(ready,'API did not start');
 const post=async(body,auth=true)=>fetch(origin+'/api/vector',{method:'POST',headers:{origin,'content-type':'application/json',...(auth?{cookie:'intra_session='+token}:{})},body:JSON.stringify(body)});
 const id='00000000-0000-4000-8000-000000000001';
 assert((await post({action:'single',id,confirm:true},false)).status===401,'anonymous call not refused');
 assert((await post({action:'single',id,confirm:true})).status===409,'single before trial not refused');
 assert((await post({action:'settings',external:true,automatic:true,paused:false})).status===409,'global pause bypass');
 const trial=await post({action:'startTrial',confirm:true});assert(trial.ok,'trial start API failed');
 const a=await trial.json(), again=await post({action:'startTrial',confirm:true});assert(again.ok&&(await again.json()).started_at===a.started_at,'trial reset allowed');
 assert((await post({action:'single',id,confirm:true})).status===409,'unknown job not refused');
 assert((await post({action:'probe'})).status===409,'paid probe not refused');
 d=openDatabase();
 assert(d.prepare('SELECT paused FROM vector_settings WHERE id=1').get()?.paused===1,'pause changed');
 assert(d.prepare('SELECT count(*) n FROM vector_usage').get().n===0,'unexpected paid usage');
 d.close();
 console.log('ISOLATED_HTTP_GUARDS PASS');
}finally{child.kill('SIGTERM');await new Promise(r=>child.once('exit',r))}
JS
docker run --rm --network none --user 0 --mount "type=bind,source=$b,target=/backup,readonly" -e INTRA_DB=/tmp/phase03-api.sqlite -e INTRA_MEDIA_DIR=/tmp/phase03-media -e INTRA_VECTOR_CONTROLLED=1 -e INTRA_VECTOR_ENDPOINT=https://mock.invalid/v1/chat/completions -e INTRA_VECTOR_KEY=synthetic -e INTRA_VECTOR_MODEL=fake -e INTRA_VECTOR_INPUT_RUB_PER_MILLION=600 -e INTRA_VECTOR_OUTPUT_RUB_PER_MILLION=1200 -e INTRA_VECTOR_MONTHLY_RUB=2000 -e INTRA_SPEECHKIT_API_KEY= -e INTRA_EMBEDDING_ENDPOINT= --entrypoint node "$newtag" /backup/api-test.mjs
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
docker exec -i "$cid" node --input-type=module - < "$b/pause.mjs"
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
# Only the offline candidate is migrated; original volumes and archives are retained.
docker run --rm --network none --user 0 --mount "type=volume,source=$nd,target=/data" --mount "type=bind,source=$b,target=/backup" --entrypoint node "$newtag" /backup/schema.mjs before
docker run --rm --network none --user 0 --mount "type=volume,source=$nd,target=/data" --mount "type=bind,source=$b,target=/backup,readonly" --entrypoint node "$newtag" /backup/schema.mjs migrate
docker run --rm --network none --user 0 --mount "type=volume,source=$nd,target=/data" --entrypoint sh "$newtag" -ec 'chown node:node /data/intra.sqlite; for f in /data/intra.sqlite-wal /data/intra.sqlite-shm; do if test -e "$f"; then chown node:node "$f"; fi; done'
locks=(-e INTRA_VECTOR_CONTROLLED=1 -e INTRA_VECTOR_ENDPOINT= -e INTRA_VECTOR_KEY= -e INTRA_VECTOR_KEY_FILE=/nonexistent/intra-disabled.key -e INTRA_EMBEDDING_ENDPOINT= -e INTRA_EMBEDDING_KEY= -e INTRA_SPEECHKIT_API_KEY=)
docker run -d --name "$smoke" --network none "${locks[@]}" -e "ORIGIN=https://$INTRA_DOMAIN" --mount "type=volume,source=$nd,target=/data" --mount "type=volume,source=$nm,target=/media" "$newtag" >/dev/null
health "$smoke"; checkcode docker exec "$smoke"
docker stop "$smoke" >/dev/null; docker rm "$smoke" >/dev/null
docker run --rm --network none --user 0 --mount "type=volume,source=$nd,target=/data" --mount "type=bind,source=$b,target=/backup,readonly" --entrypoint node "$newtag" /backup/schema.mjs after
cp "$b/new.override.json" compose.override.yaml
"${dc[@]}" up -d --no-build --pull never --no-deps --force-recreate app
health "$cid"; checkcode docker exec "$cid"
[[ $(docker inspect -f '{{.Image}}' "$cid") == "$newid" ]]
[[ $(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$cid") == "$target" ]]
docker inspect "$cid" | python3 -c 'import json,sys,os; c=json.load(sys.stdin)[0]; m={v["Destination"]:v["Name"] for v in c["Mounts"] if v["Type"]=="volume"}; assert m=={"/data":os.environ["ND"],"/media":os.environ["NM"]}; e=dict(x.split("=",1) for x in c["Config"]["Env"]); assert all(e.get(k)=="" for k in ("INTRA_VECTOR_ENDPOINT","INTRA_VECTOR_KEY","INTRA_EMBEDDING_ENDPOINT","INTRA_EMBEDDING_KEY","INTRA_SPEECHKIT_API_KEY")); assert e["INTRA_VECTOR_KEY_FILE"]=="/nonexistent/intra-disabled.key" and e["INTRA_VECTOR_CONTROLLED"]=="1"; print("RUNNING_CONFIG PASS")'
docker exec -i "$cid" node --input-type=module < "$b/pause.mjs"
# Restore original Vector connection only after locked smoke and live checks. Caddy is still stopped.
# Pause is retained, SpeechKit/embedding remain disabled exactly as before.
cp "$b/resume.override.json" compose.override.yaml
"${dc[@]}" up -d --no-build --pull never --no-deps --force-recreate app
health "$cid"; checkcode docker exec "$cid"
[[ $(docker inspect -f '{{.Image}}' "$cid") == "$newid" ]]
docker exec -i "$cid" node --input-type=module < "$b/pause.mjs"
docker inspect "$cid" | python3 -c 'import json,sys,os; c=json.load(sys.stdin)[0]; old=json.load(open(os.path.join(os.environ["BACKUP"],"container.json")))[0]; env=lambda x:dict(v.split("=",1) for v in x["Config"]["Env"]); e=env(c); prev=env(old); assert all(e.get(k)==v for k,v in prev.items() if k.startswith("INTRA_") or k=="ORIGIN"); assert e.get("INTRA_VECTOR_CONTROLLED")=="1"; assert not e.get("INTRA_SPEECHKIT_API_KEY") and not e.get("INTRA_EMBEDDING_ENDPOINT") and not e.get("INTRA_EMBEDDING_KEY"); assert {m["Destination"]:m["Name"] for m in c["Mounts"] if m["Type"]=="volume"}=={"/data":os.environ["ND"],"/media":os.environ["NM"]}; print("VECTOR_CONFIG_RESTORED_PAUSED PASS")'
docker exec "$cid" node --input-type=module -e 'import {DatabaseSync} from "node:sqlite";const d=new DatabaseSync("/data/intra.sqlite",{readOnly:true});if(d.prepare("SELECT paused FROM vector_settings WHERE id=1").get()?.paused!==1)throw Error("Pause lost");console.log("CONTROLLED_PAUSE PASS");d.close()'
# Final read-only ledger verification before public exposure.
docker run --rm --network none --user 0 --mount "type=volume,source=$nd,target=/data" --mount "type=bind,source=$b,target=/backup,readonly" --entrypoint node "$newtag" /backup/schema.mjs final
echo "TRIAL_USAGE_QUOTA_PRESERVED PASS"
# No automatic rollback once traffic could reach the new app.
exposed=1
"${dc[@]}" up -d --no-build --pull never --no-deps caddy
https
echo "CUTOVER PASS: $target"
echo "Old volumes retained: $data $media"
echo "New volumes: $nd $nm"
echo "Vector controlled mode enabled; existing trial, charges and quotas preserved. Global pause retained."
echo "Open Vector > Memory and latest job results. Do not start a paid analysis during acceptance."
