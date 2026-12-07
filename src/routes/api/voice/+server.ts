import {json} from '@sveltejs/kit';
import {z} from 'zod';
import {db} from '../../../lib/server/db';
import {LibraryError} from '../../../lib/server/library';
import {saveVoice,voiceControl,voiceEntry,voiceJobs} from '../../../lib/server/vector/voice';
import {speechKey} from '../../../lib/server/vector/speechkit';
import type {RequestHandler} from './$types';

const id=z.uuid();
const errors=(reason:unknown)=>reason instanceof LibraryError ? json({message:reason.message},{status:reason.status})
  : json({message:'Действие с аудиозаписью не выполнено.'},{status:422});
export const GET:RequestHandler=({url})=>{
  try {
    const entry=id.parse(url.searchParams.get('entry'));
    const audio=url.searchParams.get('audio');
    if(audio) {
      voiceEntry(entry);
      const row=db().prepare('SELECT audio,mime FROM entry_voice WHERE entry_id=? AND id=?').get(entry,id.parse(audio));
      if(!(row?.audio instanceof Uint8Array))return json({message:'Аудиозапись недоступна.'},{status:404});
      const ext=row.mime==='audio/mp4'?'m4a':row.mime==='audio/ogg'?'ogg':'webm';
      return new Response(new Uint8Array(row.audio),{headers:{'Content-Type':String(row.mime),'Content-Disposition':'attachment; filename="voice.'+ext+'"'}});
    }
    return json({enabled:Boolean(speechKey()),jobs:voiceJobs(entry)});
  } catch(reason){return errors(reason);}
};
export const POST:RequestHandler=async ({request,url})=>{
  if(request.headers.get('origin')!==url.origin)return json({message:'Запрос отклонён.'},{status:403});
  try {
    const entry=id.parse(url.searchParams.get('entry'));
    const mode=url.searchParams.get('action');
    if(mode==='retry'||mode==='delete')return json(voiceControl(entry,id.parse(url.searchParams.get('id')),mode));
    if(request.headers.get('x-intra-voice-consent')!=='yes')return json({message:'Подтвердите передачу аудио.'},{status:403});
    return json(await saveVoice(entry,request,request.headers.get('x-intra-voice-keep')==='yes',id.optional().parse(request.headers.get('x-intra-voice-id')??undefined)),{status:201});
  } catch(reason){return errors(reason);}
};
