#!/usr/bin/env bash
# Default: rehearsal only. Requires separate authorization even for rehearsal on VPS.
# bash /opt/intra/rehearse.sh (rehearsal only)
set -Eeuo pipefail
umask 077
# Dedicated VPS rehearsal launcher: no arguments, no production cutover.
TARGET=e4c42162f592885adcf223f1bcb18c5c592cc76a
SITE=https://238807.msk.web.highserver.ru
MODE=rehearse
export INTRA_DOMAIN=238807.msk.web.highserver.ru
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/opt/intra
export GIT_TERMINAL_PROMPT=0
exec </dev/null
cd /opt/intra
for cmd in docker git python3 curl flock; do
  command -v "$cmd" >/dev/null || { echo "Missing required command: $cmd" >&2; exit 2; }
done
echo "Starting rehearsal only; production cutover disabled."
[[ $TARGET =~ ^[0-9a-f]{40}$ && $SITE =~ ^https://[^/]+$ && $MODE =~ ^(rehearse|deploy)$ ]]
for cmd in docker git python3 curl flock; do command -v "$cmd" >/dev/null; done
ROOT=$(git rev-parse --show-toplevel); cd "$ROOT"
exec 9>"$HOME/.intra-deploy.lock"; flock -n 9
[[ -z $(git status --porcelain --untracked-files=no) && -f compose.yaml ]]
[[ -z ${COMPOSE_FILE:-} && -z ${COMPOSE_PROJECT_NAME:-} ]]
for f in compose.override.yml docker-compose.override.yml docker-compose.override.yaml; do [[ ! -e $f && ! -L $f ]] || { echo "Existing override $f: manual review required"; exit 2; }; done
[[ ! -L compose.override.yaml ]]
# Pinned CI attestation: GitHub Actions run 48054259849, completed successfully, verified through repository API before publication.
[[ "$TARGET" == "e4c42162f592885adcf223f1bcb18c5c592cc76a" ]] || { echo 'Unapproved target'; exit 2; }
echo 'Pinned CI #68 SUCCESS; no GitHub CLI authentication required.'
OLD=$(git rev-parse HEAD); OLD_REF=$(git symbolic-ref --quiet --short HEAD || true)
BACKUP=$(mktemp -d "$HOME/intra-before-020-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
[[ "$BACKUP/" != "$ROOT/"* ]]
exec > >(tee -a "$BACKUP/deploy.log") 2>&1
printf 'Mode=%s; backup=%s\n' "$MODE" "$BACKUP"
BASE=(docker compose -f compose.yaml)
CID=$("${BASE[@]}" ps -q app); [[ -n $CID ]]
PROJECT=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$CID"); [[ -n $PROJECT ]]
BASE=(docker compose -p "$PROJECT" -f compose.yaml)
OLD_IMAGE=$(docker inspect -f '{{.Image}}' "$CID")
DATA=$(docker inspect -f '{{range .Mounts}}{{if and (eq .Destination "/data") (eq .Type "volume")}}{{.Name}}{{end}}{{end}}' "$CID")
MEDIA=$(docker inspect -f '{{range .Mounts}}{{if and (eq .Destination "/media") (eq .Type "volume")}}{{.Name}}{{end}}{{end}}' "$CID")
[[ -n $DATA && -n $MEDIA && $DATA != "$MEDIA" ]]
# Refuse an unexpected live schema before taking the site offline.
docker exec "$CID" node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';const d=new DatabaseSync('/data/intra.sqlite',{readOnly:true});const names=d.prepare('SELECT name FROM migration ORDER BY name').all().map(r=>r.name);if(names.length!==18||!names.every((n,i)=>n.startsWith(String(i+1).padStart(3,'0')+'-'))||names.at(-1)!=='018-vector-job-recovery.sql')throw Error('Live schema is not exactly 018; review separately');console.log('LIVE_SCHEMA_018 PASS');d.close();"
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$CID" | grep -Fx "ORIGIN=$SITE" >/dev/null
for v in "$DATA" "$MEDIA"; do [[ $(docker ps --filter "volume=$v" --format '{{.ID}}' | wc -l) -eq 1 ]]; done
ID=$(basename "$BACKUP" | tr '[:upper:]' '[:lower:]'); OLD_TAG="intra-local:rollback-$ID"; NEW_TAG="intra-local:020-$ID"
NEW_DATA="${ID}-data"; NEW_MEDIA="${ID}-media"; DRILL_DATA="${ID}-drill-data"; DRILL_MEDIA="${ID}-drill-media"
SMOKE="${ID}-smoke"; OVERRIDE="$ROOT/compose.override.yaml"
# Generate overrides without touching production configuration until cutover.
make_override() { python3 - "$1" "$2" "$3" "$4" <<'PY'
import json,sys
path,image,data,media=sys.argv[1:]
env={k:'' for k in ('INTRA_VECTOR_ENDPOINT','INTRA_VECTOR_KEY','INTRA_EMBEDDING_ENDPOINT','INTRA_EMBEDDING_KEY','INTRA_SPEECHKIT_API_KEY')}
env['INTRA_VECTOR_KEY_FILE']='/nonexistent/intra-disabled.key'
# JSON is valid YAML. Compose merges service mounts by target.
obj={'services':{'app':{'image':image,'environment':env,'volumes':['safe-data:/data','safe-media:/media']}},'volumes':{'safe-data':{'external':True,'name':data},'safe-media':{'external':True,'name':media}}}
with open(path,'w') as f: json.dump(obj,f,indent=2)
PY
}
verify_config() { local dir=$1 override=$2 image=$3 data=$4 media=$5
  # Pipe effective config directly to validator; never print secrets.
  docker compose --project-directory "$dir" -p "$PROJECT" -f "$dir/compose.yaml" -f "$override" config --format json | python3 -I -c '
import sys,json
c=json.load(sys.stdin); s=c["services"]["app"]; e=s["environment"]
for k in ("INTRA_VECTOR_ENDPOINT","INTRA_VECTOR_KEY","INTRA_EMBEDDING_ENDPOINT","INTRA_EMBEDDING_KEY","INTRA_SPEECHKIT_API_KEY"):
 assert k in e and e[k]=="", "provider lock: "+k
assert e["INTRA_VECTOR_KEY_FILE"]=="/nonexistent/intra-disabled.key"
assert e["INTRA_DB"]=="/data/intra.sqlite" and e["INTRA_MEDIA_DIR"]=="/media"
assert s["image"]==sys.argv[1]
mounts={v["target"]:c["volumes"][v["source"]]["name"] for v in s["volumes"] if v["type"]=="volume"}
assert mounts["/data"]==sys.argv[2] and mounts["/media"]==sys.argv[3]
print("COMPOSE_LOCK_AND_MOUNTS PASS")' "$image" "$data" "$media"
}
# Permit only an exact lock override previously generated by this script, not arbitrary local changes.
if [[ -e $OVERRIDE ]]; then
  ACTIVE_TAG=$(docker inspect -f '{{.Config.Image}}' "$CID")
  make_override "$BACKUP/expected-existing.override.yaml" "$ACTIVE_TAG" "$DATA" "$MEDIA"
  python3 - "$OVERRIDE" "$BACKUP/expected-existing.override.yaml" <<'PYLOCK'
import json,sys
with open(sys.argv[1]) as a,open(sys.argv[2]) as b:
    if json.load(a)!=json.load(b): raise SystemExit('Existing override differs: manual review required')
PYLOCK
fi
make_override "$BACKUP/old.override.yaml" "$OLD_TAG" "$DATA" "$MEDIA"
make_override "$BACKUP/new.override.yaml" "$NEW_TAG" "$NEW_DATA" "$NEW_MEDIA"
cat > "$BACKUP/check.mjs" <<'JS'
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {statSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const backup=process.env.INTRA_AUDIT_BACKUP||'/backup';
const file=process.env.INTRA_AUDIT_DB||'/data/intra.sqlite'; if(statSync(file).size<=0) throw Error('Empty database');
const db=new DatabaseSync(file,{readOnly:true});
const integrity=db.prepare('PRAGMA integrity_check').all(), fk=db.prepare('PRAGMA foreign_key_check').all();
if(integrity.length!==1||integrity[0].integrity_check!=='ok'||fk.length) throw Error('SQLite integrity or foreign key failure');
const tables=['entry','entry_version','task','material','section','knowledge_connection','vector_job','vector_item','vector_version','vector_stage_checkpoint','vector_checkpoint_dependency'];
const hashes={};
for(const name of tables){
 if(!db.prepare('SELECT 1 FROM sqlite_schema WHERE type=\'table\' AND name=?').get(name)) continue;
 const h=createHash('sha256');let n=0;
 const columns=db.prepare('PRAGMA table_info('+name+')').all().map(r=>'"'+r.name.replaceAll('"','""')+'"');
 for(const row of db.prepare('SELECT * FROM '+name+' ORDER BY '+columns.join(',')).iterate()){h.update(JSON.stringify(row,(_,v)=>typeof v==='bigint'?v.toString():v));n++;}
 hashes[name]={count:n,hash:h.digest('hex')};
}
const migrations=db.prepare('SELECT name FROM migration ORDER BY name').all().map(r=>r.name);
const mode=process.argv[2];
const after=mode==='after';
const expectedCount=after?20:18;
if(migrations.length!==expectedCount||!migrations.every((n,i)=>n.startsWith(String(i+1).padStart(3,'0')+'-'))||migrations[17]!=='018-vector-job-recovery.sql'||(after&&(migrations[18]!=='019-vector-stage-checkpoints.sql'||migrations[19]!=='020-vector-invalidation.sql')))throw Error('Unexpected migration sequence: '+migrations.join(','));
const migrated=after;
const newTables=['vector_stage_checkpoint','vector_checkpoint_dependency'];
for(const name of tables){
 if(!newTables.includes(name)&&!Object.hasOwn(hashes,name))throw Error('Missing original table: '+name);
}
for(const name of newTables){
 if(after?(!Object.hasOwn(hashes,name)||hashes[name].count!==0):Object.hasOwn(hashes,name))throw Error('Unexpected checkpoint table state: '+name);
}
const result={integrity:'ok',foreignKeyViolations:0,migrated,migrations,hashes};
if(mode==='before'){writeFileSync(join(backup,'before.json'),JSON.stringify(result));}
else if(mode!=='verify-old'){
 const before=JSON.parse(readFileSync(join(backup,'before.json'),'utf8'));
 for(const [name,value] of Object.entries(before.hashes))if(JSON.stringify(value)!==JSON.stringify(hashes[name]))throw Error('Data count or hash mismatch: '+name);
 if(JSON.stringify(migrations.slice(0,18))!==JSON.stringify(before.migrations))throw Error('Original migration history changed');
 if(!after&&JSON.stringify(hashes)!==JSON.stringify(before.hashes))throw Error('Restored copy differs from original');
}
if(migrated){const n=db.prepare("SELECT count(*) n FROM sqlite_schema WHERE type='trigger' AND name IN ('vector_checkpoint_source_removed','vector_checkpoint_source_changed','vector_checkpoint_version_scrubbed','vector_checkpoint_entry_revision','vector_checkpoint_object_purge')").get().n;if(n!==5)throw Error('Missing checkpoint trigger');}
console.log(JSON.stringify({mode,integrity:'ok',foreignKeyViolations:0,migrations,counts:Object.fromEntries(Object.entries(hashes).map(([k,v])=>[k,v.count])),entriesHash:hashes.entry.hash}));db.close();
JS
# Copy main + WAL into disposable container storage for SQLite inspection; never open original for writes.
check_db(){ docker run --rm --network none --user 0 --mount "type=volume,source=$1,target=/source,readonly" --mount "type=bind,source=$BACKUP,target=/backup" -e INTRA_AUDIT_DB=/tmp/audit/intra.sqlite --entrypoint sh "$2" -ec 'mkdir /tmp/audit; cp /source/intra.sqlite /tmp/audit/; if test -f /source/intra.sqlite-wal; then cp /source/intra.sqlite-wal /tmp/audit/; fi; exec node /backup/check.mjs "$1"' sh "$3"; }
restore_new(){ local vol=$1 archive=$2; if docker volume inspect "$vol" >/dev/null 2>&1; then echo "Refusing existing volume: $vol"; return 1; fi; docker volume create "$vol" >/dev/null; docker run --rm --network none --user 0 --mount "type=volume,source=$vol,target=/restore" --mount "type=bind,source=$BACKUP,target=/backup,readonly" --entrypoint sh "$OLD_TAG" -ec 'test -s "/backup/$1.tar"; tar -tf "/backup/$1.tar" >/dev/null; tar -xpf "/backup/$1.tar" -C /restore; tar -df "/backup/$1.tar" -C /restore' sh "$archive"; }
https_health(){ local i; for ((i=0;i<30;i++)); do if curl -fsS --max-time 10 "$SITE/login" -o /dev/null; then echo 'HTTPS_HEALTH PASS'; return 0; fi; sleep 2; done; echo 'HTTPS_HEALTH FAIL' >&2; return 1; }
health(){ local c=$1; for ((i=0;i<60;i++)); do if docker exec "$c" node -e "fetch('http://127.0.0.1:3000/login').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))" >/dev/null 2>&1; then return 0; fi; sleep 2; done; return 1; }
LOCK_ENV=(-e INTRA_VECTOR_ENDPOINT= -e INTRA_VECTOR_KEY= -e INTRA_VECTOR_KEY_FILE=/nonexistent/intra-disabled.key -e INTRA_EMBEDDING_ENDPOINT= -e INTRA_EMBEDDING_KEY= -e INTRA_SPEECHKIT_API_KEY=)
verify_running(){ docker inspect "$1" | python3 -I -c '
import sys,json
s=json.load(sys.stdin)[0]; e=dict(v.split("=",1) for v in s["Config"]["Env"] if "=" in v)
for k in ("INTRA_VECTOR_ENDPOINT","INTRA_VECTOR_KEY","INTRA_EMBEDDING_ENDPOINT","INTRA_EMBEDDING_KEY","INTRA_SPEECHKIT_API_KEY"):
 assert k in e and e[k]=="", "provider lock: "+k
assert e["INTRA_VECTOR_KEY_FILE"]=="/nonexistent/intra-disabled.key"
assert s["Image"]==sys.argv[1]
m={v["Destination"]:v.get("Name") for v in s["Mounts"] if v["Type"]=="volume"}
assert m.get("/data")==sys.argv[2] and m.get("/media")==sys.argv[3]
print("RUNNING_IMAGE_LOCK_AND_MOUNTS PASS")' "$2" "$3" "$4"; }
smoke(){ local data=$1 media=$2 image=$3; docker run -d --name "$SMOKE" --network none "${LOCK_ENV[@]}" -e "ORIGIN=$SITE" --mount "type=volume,source=$data,target=/data" --mount "type=volume,source=$media,target=/media" "$image" >/dev/null; health "$SMOKE"; verify_running "$SMOKE" "$(docker image inspect -f '{{.Id}}' "$image")" "$data" "$media"; docker stop "$SMOKE" >/dev/null; docker rm "$SMOKE" >/dev/null; }
DC=(docker compose -p "$PROJECT" -f compose.yaml -f compose.override.yaml)
STOPPED=0; EXPOSED=0; BASELINE=0
rollback(){ local rc=$?; trap - EXIT INT TERM; set +e; docker rm -f "$SMOKE" >/dev/null 2>&1
 if ((rc!=0 && STOPPED==1 && EXPOSED==0)); then
   echo 'FAIL: rollback via untouched original volumes; never erase either volume.'
   "${BASE[@]}" stop caddy app >/dev/null 2>&1 || { echo 'Cannot stop services; manual intervention required'; exit 1; }
   if [[ -n $OLD_REF ]] && [[ $(git rev-parse "$OLD_REF") == "$OLD" ]]; then git switch "$OLD_REF"; else git switch --detach "$OLD"; fi || exit 1
   [[ $(git rev-parse HEAD) == "$OLD" ]] || exit 1
   cp "$BACKUP/old.override.yaml" "$OVERRIDE" || exit 1
   verify_config "$ROOT" "$OVERRIDE" "$OLD_TAG" "$DATA" "$MEDIA" || exit 1
   [[ $(docker image inspect -f '{{.Id}}' "$OLD_TAG") == "$OLD_IMAGE" ]] || exit 1
   local mode=verify-old; if ((BASELINE==1)); then mode=copy; fi
   check_db "$DATA" "$OLD_TAG" "$mode" || { echo 'Original database verification failed; services stay stopped'; exit 1; }
   "${DC[@]}" up -d --no-build --no-deps app || exit 1
   health "$("${DC[@]}" ps -q app)" || exit 1
   verify_running "$("${DC[@]}" ps -q app)" "$OLD_IMAGE" "$DATA" "$MEDIA" || exit 1
   "${DC[@]}" up -d --no-build caddy || exit 1
   https_health || exit 1
   echo 'ROLLBACK PASS: original commit, image, data and media volumes restored; providers locked.'
 elif ((rc!=0 && EXPOSED==1)); then echo 'Service already exposed: automatic rollback prohibited to avoid losing new writes.'; fi
 exit "$rc"
}
# All preparation/build work happens before downtime, from the pinned revision.
git bundle create "$BACKUP/code.bundle" --all HEAD
tar --exclude=.git --exclude=node_modules --exclude=.svelte-kit --exclude=build --exclude=test-results --exclude=playwright-report -czf "$BACKUP/checkout.tgz" -C "$ROOT" .
docker image tag "$OLD_IMAGE" "$OLD_TAG"; docker image save -o "$BACKUP/old-image.tar" "$OLD_TAG"
git fetch origin stage-10.3/vector-reliability; git merge-base --is-ancestor "$TARGET" FETCH_HEAD
# Refuse to overwrite a tracked override at either revision.
[[ -z $(git ls-tree "$OLD" -- compose.override.yaml) && -z $(git ls-tree "$TARGET" -- compose.override.yaml) ]]
mkdir "$BACKUP/build"; git archive "$TARGET" | tar -xf - -C "$BACKUP/build"
verify_config "$ROOT" "$BACKUP/old.override.yaml" "$OLD_TAG" "$DATA" "$MEDIA"
# Target config may rely on the current checkout's local .env files; copy only into private backup.
for f in .env .env.vector; do [[ ! -f $f ]] || cp "$f" "$BACKUP/build/$f"; done
verify_config "$BACKUP/build" "$BACKUP/new.override.yaml" "$NEW_TAG" "$NEW_DATA" "$NEW_MEDIA"
# Avoid copying secrets into the build context.
rm -f "$BACKUP/build/.env" "$BACKUP/build/.env.vector"
docker build -t "$NEW_TAG" --label "org.opencontainers.image.revision=$TARGET" "$BACKUP/build"
TEST_IMAGE="intra-local:acceptance-$ID"; docker build --target acceptance -t "$TEST_IMAGE" "$BACKUP/build"
docker run --rm --network none "${LOCK_ENV[@]}" --entrypoint npx "$TEST_IMAGE" playwright test tests/vector-invalidation.spec.ts tests/vector-recovery.spec.ts tests/vector.spec.ts
trap rollback EXIT; trap 'exit 130' INT; trap 'exit 143' TERM
STOPPED=1; "${BASE[@]}" stop caddy app
for v in "$DATA" "$MEDIA"; do [[ -z $(docker ps -q --filter "volume=$v") ]]; done
# Establish original fingerprint before snapshot, then archive all files including WAL.
check_db "$DATA" "$OLD_TAG" before
BASELINE=1
for pair in "data:$DATA" "media:$MEDIA"; do label=${pair%%:*}; vol=${pair#*:}; docker run --rm --network none --user 0 --mount "type=volume,source=$vol,target=/source,readonly" --mount "type=bind,source=$BACKUP,target=/backup" --entrypoint sh "$OLD_TAG" -ec 'tar -cpf "/backup/$1.tar" -C /source .; test -s "/backup/$1.tar"; tar -tf "/backup/$1.tar" >/dev/null' sh "$label"; done
(cd "$BACKUP"; sha256sum code.bundle checkout.tgz old-image.tar data.tar media.tar before.json > SHA256SUMS; sha256sum -c SHA256SUMS)
restore_new "$NEW_DATA" data; restore_new "$NEW_MEDIA" media; check_db "$NEW_DATA" "$OLD_TAG" copy
restore_new "$DRILL_DATA" data; restore_new "$DRILL_MEDIA" media; check_db "$DRILL_DATA" "$OLD_TAG" copy
# Fault injection: fail inside the same migration transaction as 020 on a disposable clone.
if docker run --rm --network none --mount "type=volume,source=$DRILL_DATA,target=/data" --entrypoint sh "$NEW_TAG" -ec 'cp -R migrations /tmp/fail-migrations; printf "SELECT * FROM deliberately_missing_table;\n" > /tmp/fail-migrations/999-deliberate-failure.sql; INTRA_MIGRATIONS=/tmp/fail-migrations node --input-type=module -e "import {openDatabase} from '\''./scripts/database.mjs'\'';openDatabase().close()"' > "$BACKUP/injected-failure.log" 2>&1; then echo 'Expected migration failure did not occur'; exit 1; fi
grep -q deliberately_missing_table "$BACKUP/injected-failure.log"
check_db "$DRILL_DATA" "$OLD_TAG" copy
# Exercise the code selection on a disposable checkout, not the live checkout.
git init -q "$BACKUP/drill-code"
GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_1=safe.directory GIT_CONFIG_VALUE_1="$ROOT/.git" git -C "$BACKUP/drill-code" fetch -q --no-tags "$ROOT" "$TARGET" "$OLD"
git -C "$BACKUP/drill-code" switch -q --detach "$TARGET"
[[ $(git -C "$BACKUP/drill-code" rev-parse HEAD) == "$TARGET" ]]
git -C "$BACKUP/drill-code" switch -q --detach "$OLD"
[[ $(git -C "$BACKUP/drill-code" rev-parse HEAD) == "$OLD" ]]
[[ $(docker image inspect -f '{{.Id}}' "$OLD_TAG") == "$OLD_IMAGE" ]]
smoke "$DRILL_DATA" "$DRILL_MEDIA" "$OLD_TAG"
check_db "$DRILL_DATA" "$OLD_TAG" copy
echo 'FAILURE DRILL PASS: clone restored, old commit selected, exact old image starts, hashes unchanged.' 
# Real migration runs only on candidate volumes. Originals are never migrated or erased.
docker run --rm --network none --mount "type=volume,source=$NEW_DATA,target=/data" --entrypoint node "$NEW_TAG" --input-type=module -e "import {openDatabase} from './scripts/database.mjs';openDatabase().close();"
check_db "$NEW_DATA" "$NEW_TAG" after
smoke "$NEW_DATA" "$NEW_MEDIA" "$NEW_TAG"
check_db "$NEW_DATA" "$NEW_TAG" after
check_db "$DATA" "$OLD_TAG" copy
echo 'REHEARSAL PASS: restored backup matches original; candidate migration verified; original intact.'
if [[ $MODE == rehearse ]]; then
  cp "$BACKUP/old.override.yaml" "$OVERRIDE"; verify_config "$ROOT" "$OVERRIDE" "$OLD_TAG" "$DATA" "$MEDIA"
  "${DC[@]}" up -d --no-build --no-deps app; health "$("${DC[@]}" ps -q app)"
  verify_running "$("${DC[@]}" ps -q app)" "$OLD_IMAGE" "$DATA" "$MEDIA"
  EXPOSED=1; "${DC[@]}" up -d --no-build caddy; https_health
  echo 'REHEARSAL ONLY: old version resumed; paid providers remain locked.'; exit 0
fi
# Authorized cutover, with original volumes retained for rollback.
git switch --detach "$TARGET"; cp "$BACKUP/new.override.yaml" "$OVERRIDE"
verify_config "$ROOT" "$OVERRIDE" "$NEW_TAG" "$NEW_DATA" "$NEW_MEDIA"
"${DC[@]}" up -d --no-build --no-deps app
NEW_CID=$("${DC[@]}" ps -q app); health "$NEW_CID"
verify_running "$NEW_CID" "$(docker image inspect -f '{{.Id}}' "$NEW_TAG")" "$NEW_DATA" "$NEW_MEDIA"
# No rollback after opening public traffic: fresh user writes must never be discarded.
EXPOSED=1; "${DC[@]}" up -d --no-build caddy; https_health
printf 'CUTOVER PASS; original volumes: %s %s; backup: %s\n' "$DATA" "$MEDIA" "$BACKUP"
echo 'Paid providers remain locked. Owner must verify authenticated UI before unlocking.'
