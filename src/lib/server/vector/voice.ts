import {randomUUID} from 'node:crypto';
import {statfs} from 'node:fs/promises';
import {dirname} from 'node:path';
import {db} from '../db';
import {getEntry,LibraryError} from '../library';
import {providerSettings,VectorFault} from './provider';
import {polishSegments} from './note-edit';
import {policyFor,settings} from './context';
import {speechKey,submitSpeech,pollSpeech,maxVoiceBytes,voiceMimes} from './speechkit';

export function voiceEntry(id:string) {
  const note=getEntry(id);
  if(!note || note.state==='trash')throw new LibraryError(404,'Запись недоступна.');
  return note;
}
export async function saveVoice(entry:string,request:Request,keep:boolean,uploadId?:string) {
  const prior=uploadId && db().prepare('SELECT entry_id FROM entry_voice WHERE id=?').get(uploadId);
  if(prior && prior.entry_id===entry) return {id:uploadId!};
  if(prior) throw new LibraryError(409,'Идентификатор аудио уже использован.');
  voiceEntry(entry);
  if(!speechKey())throw new LibraryError(409,'Распознавание речи не настроено.');
  const mime=request.headers.get('content-type')?.split(';')[0] ?? '';
  if(!voiceMimes.some((type)=>type===mime))throw new LibraryError(415,'Формат записи не поддерживается.');
  const length=Number(request.headers.get('content-length'));
  if(!request.body || !Number.isSafeInteger(length) || length<=0 || length>maxVoiceBytes)
    throw new LibraryError(413,'Аудиозапись должна занимать не более 12 МБ.');
  const storage=await statfs(dirname(process.env.INTRA_DB||'data/intra.sqlite'));
  if(storage.bavail*storage.bsize<512*1024*1024+length*3)throw new LibraryError(507,'Недостаточно свободного места.');
  if(Number(db().prepare('SELECT count(*) total FROM entry_voice WHERE audio IS NOT NULL').get()?.total)>=12)
    throw new LibraryError(409,'Удалите ненужные сохранённые записи из списка голосовых черновиков.');
  const data=new Uint8Array(length),reader=request.body.getReader();
  let received=0;
  try {
    for(;;) {
      const part=await reader.read();
      if(part.done)break;
      if(received+part.value.byteLength>length)throw new LibraryError(413,'Не удалось принять аудио целиком.');
      data.set(part.value,received);received+=part.value.byteLength;
    }
  } finally {await reader.cancel().catch(()=>undefined);}
  if(received!==length)throw new LibraryError(400,'Получена только часть аудиозаписи.');
  voiceEntry(entry);
  const id=uploadId ?? randomUUID(),now=Date.now();
  db().prepare(`INSERT INTO entry_voice(id,entry_id,audio,mime,keep,state,created_at,updated_at)
    VALUES(?,?,?,?,?,'ready',?,?)`).run(id,entry,data,mime,Number(keep),now,now);
  return {id};
}
export function voiceJobs(entry:string) {
  voiceEntry(entry);
  return db().prepare(`SELECT id,state,transcript,corrected,created_at,error,audio IS NOT NULL retained
    FROM entry_voice WHERE entry_id=? ORDER BY created_at DESC LIMIT 16`).all(entry);
}
export function voiceControl(entry:string,id:string,action:'retry'|'delete') {
  voiceEntry(entry);
  if(action==='delete')db().prepare('DELETE FROM entry_voice WHERE id=? AND entry_id=?').run(id,entry);
  else db().prepare(`UPDATE entry_voice SET state=CASE WHEN transcript IS NOT NULL THEN 'transcribed'
    WHEN operation IS NOT NULL THEN 'submitted' ELSE 'ready' END,error=NULL,updated_at=?
    WHERE id=? AND entry_id=? AND state='failed' AND (audio IS NOT NULL OR transcript IS NOT NULL)`).run(Date.now(),id,entry);
  return {};
}
let active=false;
export async function voiceTick() {
  if(active || !speechKey())return;
  active=true;
  let id:string|undefined;
  try {
    const database=db();
    const now=Date.now();
    database.prepare("UPDATE entry_voice SET state='failed',error='interrupted' WHERE state='running' AND updated_at<?").run(now-120000);
    const next=database.prepare(`SELECT v.id,v.entry_id,v.mime,v.state,v.operation,v.transcript,v.created_at
      FROM entry_voice v JOIN entry e ON e.id=v.entry_id AND e.state!='trash'
      WHERE v.state IN ('ready','transcribed') OR (v.state='submitted' AND v.updated_at<?)
      ORDER BY v.created_at LIMIT 1`).get(now-15000);
    if(!next)return;
    id=String(next.id);
    const guard=()=>{
      if(!voiceEntry(String(next.entry_id)) || !database.prepare('SELECT 1 FROM entry_voice WHERE id=?').get(id!))
        throw new VectorFault('cancelled');
    };
    if(next.state==='ready') {
      database.prepare("UPDATE entry_voice SET state='running',updated_at=? WHERE id=?").run(now,id);
      const audio=database.prepare('SELECT audio FROM entry_voice WHERE id=?').get(id)?.audio;
      if(!(audio instanceof Uint8Array))throw new VectorFault('audio-format');
      const operation=await submitSpeech(audio,String(next.mime),guard);
      database.prepare("UPDATE entry_voice SET state='submitted',operation=?,updated_at=? WHERE id=?").run(operation,Date.now(),id);
    } else if(next.state==='submitted') {
      if(now-Number(next.created_at)>86400000)throw new VectorFault('speech-timeout');
      const transcript=await pollSpeech(String(next.operation));
      if(!transcript)database.prepare('UPDATE entry_voice SET updated_at=? WHERE id=?').run(Date.now(),id);
      else database.prepare("UPDATE entry_voice SET transcript=?,state='transcribed',updated_at=? WHERE id=?").run(transcript,Date.now(),id);
    } else {
      const consent=()=>{
        guard();
        const entry=voiceEntry(String(next.entry_id)),prefs=settings();
        if(!prefs.external || policyFor({kind:'entry',id:entry.id},entry.section_id,prefs.autonomy_at?'full':'closed',true)!=='full')
          throw new VectorFault('context');
      };
      consent();
      const transcript=String(next.transcript);
      const parts=transcript.match(/[^\n]{1,800}(?:\n|$)|[^\n]{1,800}/g)?.map((part)=>part.trim()).filter(Boolean)??[];
      const corrected:string[]=[];
      const byteLimit=providerSettings().inputBytes;
      let batch:string[]=[];
      for(const part of parts) {
        if(batch.length && Buffer.byteLength(JSON.stringify([...batch,part]))>Math.floor((byteLimit-900)/2.4)) {
          corrected.push(...await polishSegments(batch,consent));batch=[];
        }
        batch.push(part);
      }
      if(batch.length)corrected.push(...await polishSegments(batch,consent));
      consent();
      database.prepare("UPDATE entry_voice SET corrected=?,state='done',audio=CASE WHEN keep=1 THEN audio ELSE NULL END,updated_at=? WHERE id=?")
        .run(corrected.join('\n\n'),Date.now(),id);
    }
  } catch(reason) {
    if(id)db().prepare("UPDATE entry_voice SET state='failed',error=?,updated_at=? WHERE id=?")
      .run(reason instanceof VectorFault?reason.code:'speech-provider',Date.now(),id);
  } finally {active=false;}
}
export function startVoice() {setInterval(()=>{void voiceTick();},5000).unref();}
