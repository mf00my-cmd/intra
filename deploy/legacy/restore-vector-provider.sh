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
# Let Compose parse YAML (including JSON-compatible YAML), never assume JSON on disk.
docker compose config --format json > "$b/before.json"
docker compose -f compose.override.yaml config --no-consistency --format json > "$b/parsed.json"
python3 - <<'PY'
import os,json,pathlib
b=pathlib.Path(os.environ['BACKUP'])
obj=json.loads((b/'parsed.json').read_text())
obj.pop('name',None)
env=obj['services']['app'].setdefault('environment',{})
values={'INTRA_VECTOR_ENDPOINT':'https://ai.api.cloud.yandex.net/v1/chat/completions','INTRA_VECTOR_KEY':'','INTRA_VECTOR_KEY_FILE':'/data/vector-provider.key','INTRA_VECTOR_MODEL':'gpt://b1gt118nbl2n11jejavi/glm-5.4','INTRA_VECTOR_INPUT_RUB_PER_MILLION':'600','INTRA_VECTOR_OUTPUT_RUB_PER_MILLION':'1200','INTRA_VECTOR_MONTHLY_RUB':'2000'}
for k in ('INTRA_VECTOR_MODEL_EXTRACT','INTRA_VECTOR_MODEL_ANALYSE','INTRA_VECTOR_MODEL_CRITIQUE','INTRA_VECTOR_MODEL_RESEARCH','INTRA_VECTOR_REASONING_EFFORT'):
    env[k]=''
env.update(values)
(b/'candidate.json').write_text(json.dumps(obj,indent=2)+'\n')
PY
docker compose -f compose.yaml -f "$b/candidate.json" config --format json > "$b/effective.json"
python3 - <<'PY'
import os,json,pathlib
b=pathlib.Path(os.environ['BACKUP'])
o=json.loads((b/'container.json').read_text())[0]
c=json.loads((b/'effective.json').read_text())
prior=json.loads((b/'before.json').read_text())
s=c['services']['app']; e=s['environment']
assert e['INTRA_VECTOR_ENDPOINT']=='https://ai.api.cloud.yandex.net/v1/chat/completions'
assert e['INTRA_VECTOR_KEY_FILE']=='/data/vector-provider.key'
assert e['INTRA_VECTOR_KEY']==''
assert e['INTRA_VECTOR_MONTHLY_RUB']=='2000'
assert e['INTRA_VECTOR_INPUT_RUB_PER_MILLION']=='600'
assert e['INTRA_VECTOR_OUTPUT_RUB_PER_MILLION']=='1200'
assert s['image']==o['Config']['Image'], 'Image would change'
old={m['Destination']:m['Name'] for m in o['Mounts'] if m['Type']=='volume'}
new={m['target']:c['volumes'][m['source']]['name'] for m in s['volumes'] if m['type']=='volume'}
assert old==new,'Volume mapping would change'
assert e['INTRA_DB']=='/data/intra.sqlite'
for cfg in (c,prior):
    cfg['services']['app']['environment']={k:v for k,v in cfg['services']['app']['environment'].items() if not k.startswith('INTRA_VECTOR_')}
assert c==prior,'Non-Vector Compose configuration would change'
print('COMPOSE_CONFIG PASS; image and volumes unchanged')
PY
docker exec intra-app-1 sh -ec 'test -r /data/vector-provider.key && test -s /data/vector-provider.key'
echo 'KEY_FILE PASS'
oldid=$(docker inspect -f '{{.Image}}' intra-app-1)
tag=$(docker inspect -f '{{.Config.Image}}' intra-app-1)
[[ $(docker image inspect -f '{{.Id}}' "$tag") == "$oldid" ]]
rollback(){ rc=$?; trap - ERR; cp -p "$b/override" compose.override.yaml; docker compose up -d --no-build --pull never --force-recreate --no-deps app || true; echo "FAIL: previous configuration restored; backup $b"; exit "$rc"; }
trap rollback ERR
cp "$b/candidate.json" compose.override.yaml
docker compose up -d --no-build --pull never --force-recreate --no-deps app
docker exec intra-app-1 node -e 'const e=process.env; const fs=require("node:fs"); const k=fs.readFileSync(e.INTRA_VECTOR_KEY_FILE,"utf8").trim(); const u=new URL(e.INTRA_VECTOR_ENDPOINT); const m=e.INTRA_VECTOR_MODEL; if(!k||u.protocol!=="https:"||u.hostname!=="ai.api.cloud.yandex.net"||!/^gpt:\/\/[a-z0-9-]+\/[a-z0-9._:/-]+$/i.test(m)||Number(e.INTRA_VECTOR_MONTHLY_RUB)!==2000||Number(e.INTRA_VECTOR_INPUT_RUB_PER_MILLION)!==600||Number(e.INTRA_VECTOR_OUTPUT_RUB_PER_MILLION)!==1200)process.exit(1); console.log("VECTOR_CONFIG PASS (no API request)")'
trap - ERR
echo "Backup: $b"
echo 'Open Vector settings and refresh. No probe request was issued by this script.'
