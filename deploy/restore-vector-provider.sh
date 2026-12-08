#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd /opt/intra
export INTRA_DOMAIN=238807.msk.web.highserver.ru
export GIT_TERMINAL_PROMPT=0
b=$(mktemp -d /root/intra-vector-unlock-XXXXXX)
cp -p .env.vector "$b/env"
cp -p compose.override.yaml "$b/override"
docker inspect intra-app-1 > "$b/container.json"
export BACKUP="$b"
python3 - <<'PY'
import os,json,re,pathlib
b=pathlib.Path(os.environ['BACKUP'])
old=json.loads((b/'container.json').read_text())[0]
p=pathlib.Path('compose.override.yaml')
try: obj=json.loads(p.read_text())
except ValueError: raise SystemExit('Override is not JSON; no changes made')
app=obj['services']['app']
env=app.setdefault('environment',{})
assert isinstance(env,dict)
# Explicit overrides bypass any stale empty values in env_file or Compose.
values={'INTRA_VECTOR_ENDPOINT':'https://ai.api.cloud.yandex.net/v1/chat/completions','INTRA_VECTOR_KEY':'','INTRA_VECTOR_KEY_FILE':'/data/vector-provider.key','INTRA_VECTOR_MODEL':'gpt://b1gt118nbl2n11jejavi/glm-5.4','INTRA_VECTOR_INPUT_RUB_PER_MILLION':'600','INTRA_VECTOR_OUTPUT_RUB_PER_MILLION':'1200','INTRA_VECTOR_MONTHLY_RUB':'2000'}
for k in ('INTRA_VECTOR_MODEL_EXTRACT','INTRA_VECTOR_MODEL_ANALYSE','INTRA_VECTOR_MODEL_CRITIQUE','INTRA_VECTOR_MODEL_RESEARCH','INTRA_VECTOR_REASONING_EFFORT'):
    env[k]=''
env.update(values)
p.write_text(json.dumps(obj,indent=2)+'\n')
PY
rollback(){ rc=$?; trap - ERR; cp -p "$b/override" compose.override.yaml; echo "FAIL: configuration restored; backup $b"; exit "$rc"; }
trap rollback ERR
docker compose config --format json > "$b/effective.json"
python3 - <<'PY'
import os,json,pathlib
b=pathlib.Path(os.environ['BACKUP'])
o=json.loads((b/'container.json').read_text())[0]
c=json.loads((b/'effective.json').read_text())
s=c['services']['app']; e=s['environment']
assert e['INTRA_VECTOR_ENDPOINT']=='https://ai.api.cloud.yandex.net/v1/chat/completions'
assert e['INTRA_VECTOR_KEY_FILE']=='/data/vector-provider.key'
assert e['INTRA_VECTOR_MONTHLY_RUB']=='2000'
assert e['INTRA_VECTOR_INPUT_RUB_PER_MILLION']=='600'
assert e['INTRA_VECTOR_OUTPUT_RUB_PER_MILLION']=='1200'
assert s['image']==o['Config']['Image'], 'Image would change'
old={m['Destination']:m['Name'] for m in o['Mounts'] if m['Type']=='volume'}
new={m['target']:c['volumes'][m['source']]['name'] for m in s['volumes'] if m['type']=='volume'}
assert old==new,'Volume mapping would change'
assert e['INTRA_DB']=='/data/intra.sqlite'
print('COMPOSE_CONFIG PASS; image and volumes unchanged')
PY
docker exec intra-app-1 sh -ec 'test -r /data/vector-provider.key && test -s /data/vector-provider.key'
echo 'KEY_FILE PASS'
docker compose up -d --no-build --force-recreate --no-deps app
trap - ERR
docker exec intra-app-1 node -e 'const e=process.env; const fs=require("node:fs"); const k=fs.readFileSync(e.INTRA_VECTOR_KEY_FILE,"utf8").trim(); const u=new URL(e.INTRA_VECTOR_ENDPOINT); const m=e.INTRA_VECTOR_MODEL; if(!k||u.protocol!=="https:"||u.hostname!=="ai.api.cloud.yandex.net"||!/^gpt:\/\/[a-z0-9-]+\/[a-z0-9._:/-]+$/i.test(m)||Number(e.INTRA_VECTOR_MONTHLY_RUB)!==2000||Number(e.INTRA_VECTOR_INPUT_RUB_PER_MILLION)!==600||Number(e.INTRA_VECTOR_OUTPUT_RUB_PER_MILLION)!==1200)process.exit(1); console.log("VECTOR_CONFIG PASS (no API request)")'
echo "Backup: $b"
echo 'Open Vector settings and refresh. No probe request was issued by this script.'
