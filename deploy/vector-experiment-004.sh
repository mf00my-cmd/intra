#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
mode=${1:-dry-run}
[[ "$mode" == dry-run || "$mode" == --execute ]]
[[ $# -le 1 ]]
exec 9>/root/.intra-deploy.lock
flock -n 9
cid=intra-app-1
target=e4c42162f592885adcf223f1bcb18c5c592cc76a
[[ $(docker inspect -f '{{.State.Running}}' "$cid") == true ]]
[[ $(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$cid") == "$target" ]]
image=$(docker inspect -f '{{.Image}}' "$cid")
volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$cid")
[[ -n "$volume" && $(docker volume inspect -f '{{.Driver}}' "$volume") == local ]]
source=$(docker volume inspect -f '{{.Mountpoint}}' "$volume")
[[ -f "$source/intra.sqlite" ]]
b=$(mktemp -d /root/intra-exp004-XXXXXX)
echo "Private audit directory: $b"
mkdir "$b/data" "$b/media"
docker inspect "$cid" > "$b/container.json"
python3 - "$source" "$b" <<'PY'
import os,sys,sqlite3,pathlib,json,shutil
src=pathlib.Path(sys.argv[1]); b=pathlib.Path(sys.argv[2])
a=sqlite3.connect((src/'intra.sqlite').as_uri()+'?mode=ro',uri=True)
d=sqlite3.connect(b/'data/intra.sqlite')
a.backup(d); a.close(); d.close()
o=json.loads((b/'container.json').read_text())[0]
e=dict(x.split('=',1) for x in o['Config']['Env'])
assert e.get('INTRA_VECTOR_KEY_FILE')=='/data/vector-provider.key'
assert not e.get('INTRA_VECTOR_KEY')
shutil.copyfile(src/'vector-provider.key',b/'data/vector-provider.key')
env={k:v for k,v in e.items() if k.startswith('INTRA_VECTOR_') or k=='ORIGIN' or k.startswith('INTRA_CONTEXT_')}
env.update(INTRA_DB='/audit/intra.sqlite',INTRA_MEDIA_DIR='/media',INTRA_VECTOR_KEY_FILE='/audit/vector-provider.key',INTRA_EMBEDDING_ENDPOINT='',INTRA_EMBEDDING_KEY='',INTRA_SPEECHKIT_API_KEY='')
assert all('\n' not in v and '\r' not in v for v in env.values())
(b/'env').write_text(''.join(k+'='+v+'\n' for k,v in env.items()))
# No secrets retained in the metadata file after env extraction.
(b/'container.json').unlink()
PY
cat > "$b/data/run.mjs" <<'AUDITJS'
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,appendFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const dry=process.env.INTRA_AUDIT_MODE!=='execute';
const emit=(x)=>console.log(JSON.stringify(x));
const assert=(x,msg)=>{if(!x)throw Object.assign(new Error(msg),{safe:true})};
const target='https://ai.api.cloud.yandex.net/v1/chat/completions';
const model='gpt://b1gt118nbl2n11jejavi/glm-5.4';
const cap=20000000;
let spent=0, calls=0, blocked=false, dryReached=false;
const seen=new Set(), reports=[];
try{
 assert(process.env.INTRA_DB==='/audit/intra.sqlite','wrong DB path');
 assert(process.env.INTRA_VECTOR_ENDPOINT===target,'endpoint mismatch');
 assert(process.env.INTRA_VECTOR_MODEL===model,'model mismatch');
 for(const k of ['EXTRACT','ANALYSE','CRITIQUE'])assert(!process.env['INTRA_VECTOR_MODEL_'+k]||process.env['INTRA_VECTOR_MODEL_'+k]===model,'role model mismatch');
 assert(process.env.INTRA_VECTOR_OUTPUT_TOKENS==='3000'&&process.env.INTRA_VECTOR_REASONING_EFFORT==='medium','generation configuration mismatch');
 assert(process.env.INTRA_VECTOR_INPUT_RUB_PER_MILLION==='600'&&process.env.INTRA_VECTOR_OUTPUT_RUB_PER_MILLION==='1200','tariff mismatch');
 assert(process.env.INTRA_VECTOR_MONTHLY_RUB==='2000','monthly budget mismatch');
 const d=new DatabaseSync('/audit/intra.sqlite');
 d.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
 assert(d.prepare('PRAGMA integrity_check').all().every(x=>x.integrity_check==='ok')&&!d.prepare('PRAGMA foreign_key_check').all().length,'clone integrity failure');
 assert(d.prepare('SELECT paused,external FROM vector_settings WHERE id=1').get()?.paused===1&&d.prepare('SELECT external FROM vector_settings WHERE id=1').get()?.external===1,'Vector must be paused, external consent enabled');
 for(const t of ['vector_job','vector_research'])assert(!d.prepare("SELECT 1 FROM "+t+" WHERE state='running' LIMIT 1").get(),'active job');
 const candidates=d.prepare("SELECT j.id,j.specification,j.digest,j.automatic,j.baseline,j.extraction_checkpoint FROM vector_job j WHERE j.root_kind='entry' AND j.stage='extract' AND j.error='truncated' AND j.state='failed' AND (SELECT count(*) FROM vector_usage u WHERE u.job_id=j.id AND u.role='extract')=2 AND EXISTS(SELECT 1 FROM vector_usage u WHERE u.job_id=j.id AND u.role='extract' AND u.input_tokens=1280 AND u.output_tokens=850) AND EXISTS(SELECT 1 FROM vector_usage u WHERE u.job_id=j.id AND u.role='extract' AND u.input_tokens=1307 AND u.output_tokens=850)").all();
 assert(candidates.length===1,'historical job not uniquely identified');
 const j=candidates[0], spec=JSON.parse(j.specification);
 assert(!j.automatic&&!j.baseline&&!j.extraction_checkpoint&&spec.root.kind==='entry'&&spec.question===''&&spec.selected.length===0,'historical job conditions differ');
 assert(d.prepare('SELECT length(plain) n FROM entry WHERE id=?').get(spec.root.id)?.n===958,'root length differs');
 const deps=d.prepare('SELECT kind,source_id,source_stamp FROM vector_job_source WHERE job_id=? ORDER BY kind,source_id').all(j.id);
 assert(deps.length===2&&deps.every(x=>x.kind==='entry'),'expected two entry sources');
 assert(!d.prepare('SELECT 1 FROM vector_stage_checkpoint WHERE job_id=? LIMIT 1').get(j.id),'existing checkpoint; not a fresh run');
 assert(!d.prepare("SELECT 1 FROM vector_job WHERE digest=? AND id<>? AND state IN ('queued','running','blocked','done')").get(j.digest,j.id),'duplicate job exists');
 const now=new Date(), since=Date.UTC(now.getUTCFullYear(),now.getUTCMonth());
 const monthly=d.prepare('SELECT count(*) n,coalesce(sum(charged_micro),0) micro FROM vector_usage WHERE at>=?').get(since);
 assert(monthly.micro+cap+2483400<=2000000000,'monthly headroom insufficient');
 assert(monthly.n+3+32<=Number(process.env.INTRA_VECTOR_MONTHLY_REQUESTS||100000),'monthly request headroom insufficient');
 const maxId=d.prepare('SELECT coalesce(max(id),0) n FROM vector_usage').get().n;
 const file='/app/build/server/chunks/engine.js';
 const code=readFileSync(file,'utf8');
 assert(/async function processVectorJob\s*\(/.test(code),'compiled engine entry point unavailable');
 assert(/const packetSources\s*=\s*\[fragment\]/.test(code)&&/sources:\s*providerSources\(packetSources\)/.test(code),'packet architecture mismatch');
 // Expose an existing function in the disposable container only. No engine logic changes.
 appendFileSync(file,'\nexport { processVectorJob as auditProcessVectorJob };\n');
 const realFetch=globalThis.fetch.bind(globalThis);
 globalThis.fetch=async (url,options)=>{
   if(blocked)throw Error('audit gate closed');
   let body;
   try{
    assert(String(url)===target&&options?.method==='POST'&&options.redirect==='error','unexpected network request');
    body=JSON.parse(options.body);
    assert(body.model===model&&body.response_format?.type==='json_object','unexpected model or format');
    assert(Array.isArray(body.messages)&&body.messages.length===2&&body.messages[0].role==='system'&&body.messages[1].role==='user','unexpected message structure');
    const role=({850:'extract',2400:'analyse',1150:'critique'})[body.max_completion_tokens];
    assert(role,'unexpected output limit');
    assert(!body.messages[0].content.includes('Повтори в точном формате.'),'recovery request blocked');
    const data=JSON.parse(body.messages[1].content);
    if(role==='extract')assert(data.sources?.length===1,'Extract not isolated');
    const hash=createHash('sha256').update(role+JSON.stringify(body.messages)).digest('hex');
    assert(!seen.has(hash),'duplicate request blocked');
    const bytes=Buffer.byteLength(body.messages[0].content)+Buffer.byteLength(body.messages[1].content);
    const reserve=(bytes+1024)*600+body.max_completion_tokens*1200;
    assert(Number.isSafeInteger(reserve)&&spent+reserve<=cap,'experiment budget guard');
    const meta={role,packet:calls+1,inputBytes:bytes,maxOutput:body.max_completion_tokens,reasoning:body.reasoning_effort,reserveRub:reserve/1e6};
    emit({request:meta});
    if(dry){dryReached=true;blocked=true;throw Error('dry run: no outbound request');}
    seen.add(hash);calls++;spent+=reserve;
    // Persist reservation before the only outbound attempt for this packet.
    writeFileSync('/audit/gate.json',JSON.stringify({calls,accountedMicro:spent,reports, pending:meta}));
    const response=await realFetch(url,options);
    if(!response.ok){blocked=true;emit({role,httpStatus:response.status,chargedUnknown:true});return response;}
    const copy=response.clone();
    const reader=copy.body.getReader();const parts=[];let size=0;
    for(;;){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>180000){blocked=true;void reader.cancel();throw Error('oversize response')}parts.push(Buffer.from(x.value));}
    let result;try{result=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{blocked=true;return response;}
    const u=result.usage, finish=result.choices?.[0]?.finish_reason;
    const validUsage=Number.isSafeInteger(u?.prompt_tokens)&&u.prompt_tokens>=0&&Number.isSafeInteger(u?.completion_tokens)&&u.completion_tokens>=0;
    const actual=validUsage?u.prompt_tokens*600+u.completion_tokens*1200:null;
    if(actual!==null)spent+=actual-reserve;
    const report={...meta,finish_reason:finish??null,inputTokens:u?.prompt_tokens??null,outputTokens:u?.completion_tokens??null,reasoningTokens:u?.completion_tokens_details?.reasoning_tokens??null,costRub:actual===null?null:actual/1e6};
    reports.push(report);emit({response:report});
    if(!validUsage||actual>reserve||spent>cap||finish!=='stop')blocked=true;
    writeFileSync('/audit/gate.json',JSON.stringify({calls,accountedMicro:spent,reports,blocked}));
    return response;
   }catch(e){blocked=true;emit({gate:'closed',reason:e?.safe?e.message:dryReached?'dry-run':'transport or response failure'});throw Error('audit gate closed');}
 };
 // No app initialization, no hooks, no interval scheduler; invoke exactly one job.
 const engine=await import('file://'+file);
 d.exec('BEGIN IMMEDIATE');
 try{
   d.prepare("UPDATE vector_job SET state='cancelled' WHERE id<>? AND state IN ('queued','blocked')").run(j.id);
   d.prepare("UPDATE vector_job SET state='queued',stage='queued',error=NULL,attempts=0,lease_until=NULL,updated_at=? WHERE id=?").run(Date.now(),j.id);
   d.prepare('UPDATE vector_settings SET paused=0 WHERE id=1').run();
   d.exec('COMMIT');
 }catch(e){d.exec('ROLLBACK');throw e}
 emit({jobId:j.id,rootId:spec.root.id,sourceCount:deps.length,mode:dry?'dry-run':'execute',budgetRub:20});
 await engine.auditProcessVectorJob();
 d.prepare('UPDATE vector_settings SET paused=1 WHERE id=1').run();
 const job=d.prepare('SELECT state,stage,error,diagnostics FROM vector_job WHERE id=?').get(j.id);
 const checkpoints=d.prepare('SELECT stage,count(*) n FROM vector_stage_checkpoint WHERE job_id=? GROUP BY stage').all(j.id);
 const usage=d.prepare('SELECT role,status,input_tokens,output_tokens,charged_micro FROM vector_usage WHERE id>? ORDER BY id').all(maxId);
 // Diagnostics contain only whitelisted schema names and counters, but omit raw fields as extra precaution.
 let trace=[];try{trace=JSON.parse(job.diagnostics||'[]').map(x=>({stage:x.stage,code:x.code,attempt:x.attempt,candidates:x.candidates,verified:x.verified,submitted:x.submitted,accepted:x.accepted}))}catch{}
 const summary={jobId:j.id,state:job.state,stage:job.stage,error:job.error,checkpoints,trace,usage:dry?[]:usage,networkCalls:calls,accountedRub:spent/1e6,actualReportedRub:reports.reduce((n,r)=>n+(r.costRub??0),0),costUncertain:!dry&&(reports.length!==calls||reports.some(r=>r.costRub===null)),gateClosed:blocked};
 emit({summary});
 d.close();
 if(dry){assert(dryReached&&calls===0,'dry run did not reach provider gate');emit({result:'DRY_RUN PASS: no network request'});}
 else emit({result:job.state==='done'?'JOB_DONE':'JOB_NOT_DONE'});
 process.exitCode=dry?0:job.state==='done'?0:2;
}catch(e){emit({result:'ABORT',reason:e?.safe?e.message:'runtime error; inspect privately, no automatic retry',networkCalls:calls,accountedRub:spent/1e6});process.exitCode=1}

AUDITJS
network=none
runmode=dry-run
if [[ "$mode" == --execute ]]; then
 # Durable one-shot guard. Never automatically remove after a failure.
 (set -o noclobber; printf '%s\n' "$b" > /root/.intra-exp004.once) || { echo 'Experiment 004 already attempted; no network request'; exit 2; }
 network=bridge
 runmode=execute
fi
# Only cloned data and empty media are mounted; never the production volume or Docker socket.
docker run --rm --pull never --network "$network" --user 0 --cap-drop ALL --security-opt no-new-privileges --env-file "$b/env" -e "INTRA_AUDIT_MODE=$runmode" --mount "type=bind,source=$b/data,target=/audit" --mount "type=bind,source=$b/media,target=/media" --entrypoint node "$image" /audit/run.mjs
