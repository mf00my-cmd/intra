import {spawn} from 'node:child_process';
import {z} from 'zod';
import {readBounded,VectorFault} from './provider';

const host='https://stt.api.cloud.yandex.net/stt/v3/';
const operationPattern=/^[a-z0-9-]{1,50}$/i;
export const speechKey=()=>process.env.INTRA_SPEECHKIT_API_KEY?.trim();
export const voiceMimes=['audio/webm','audio/ogg','audio/mp4'] as const;
export const maxVoiceBytes=12*1024*1024;
export const maxVoiceSeconds=900;

async function ogg(audio:Uint8Array,mime:string):Promise<Buffer> {
  return await new Promise((resolve,reject)=>{
    const format=mime==='audio/webm'?'matroska':mime==='audio/mp4'?'mov':'ogg';
    const child=spawn('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-protocol_whitelist','pipe',
      '-threads','1','-f',format,'-i','pipe:0','-vn','-ac','1','-c:a','libopus','-b:a','24k',
      '-fs',String(4*1024*1024),'-f','ogg','pipe:1'],
      {stdio:['pipe','pipe','ignore'],timeout:45000,killSignal:'SIGKILL',env:{PATH:process.env.PATH??'/usr/bin:/bin'}});
    const chunks:Buffer[]=[];
    let bytes=0;
    child.stdout.on('data',(chunk:Buffer)=>{
      bytes+=chunk.length;
      if(bytes>=4*1024*1024)child.kill('SIGKILL');else chunks.push(chunk);
    });
    child.stdin.on('error',()=>undefined);
    child.on('error',reject);
    child.on('close',(code)=>{
      if(code!==0 || !bytes || bytes>=4*1024*1024)reject(new VectorFault('audio-format'));
      else resolve(Buffer.concat(chunks));
    });
    child.stdin.end(audio);
  });
}
const auth=()=>({authorization:'Api-Key '+speechKey(),'x-data-logging-enabled':'false'});
export async function submitSpeech(audio:Uint8Array,mime:string,verify:()=>void) {
  const content=await ogg(audio,mime);
  verify();
  const response=await fetch(host+'recognizeFileAsync',{method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),
    headers:{...auth(),'content-type':'application/json'},
    body:JSON.stringify({content:content.toString('base64'),recognitionModel:{model:'general',
      audioFormat:{containerAudio:{containerAudioType:'OGG_OPUS'}},
      languageRestriction:{restrictionType:'WHITELIST',languageCode:['ru-RU']}}})});
  if(!response.ok){await response.body?.cancel();throw new VectorFault('speech-provider');}
  const operation=z.object({id:z.string().regex(operationPattern)}).parse(await readBounded(response));
  return operation.id;
}

const transcriptShape=z.object({final:z.object({alternatives:z.array(z.object({text:z.string().max(24000)})).max(32)}).optional()});
export function decodeSpeech(body:string) {
  const pieces:string[]=[];
  for(const line of body.split(/\r?\n/).filter((value)=>value.trim())) {
    const data=JSON.parse(line) as {result?:unknown;error?:unknown};
    if(data.error)throw new VectorFault('speech-provider');
    const parsed=transcriptShape.safeParse(data.result ?? data);
    if(!parsed.success)throw new VectorFault('speech-response');
    const text=parsed.data.final?.alternatives[0]?.text.trim();
    if(text)pieces.push(text);
  }
  return pieces.join('\n');
}
export async function pollSpeech(operation:string) {
  if(!operationPattern.test(operation))throw new VectorFault('speech-response');
  const options={headers:auth(),redirect:'error' as const,signal:AbortSignal.timeout(18000)};
  const status=await fetch('https://operation.api.cloud.yandex.net/operations/'+encodeURIComponent(operation),options);
  if(!status.ok) {await status.body?.cancel();throw new VectorFault('speech-provider');}
  const result=z.object({done:z.boolean().default(false),error:z.unknown().optional()}).parse(await readBounded(status));
  if(!result.done)return;
  if(result.error)throw new VectorFault('speech-provider');
  const response=await fetch(host+'getRecognition?'+new URLSearchParams({operationId:operation}),options);
  if(!response.ok || !response.body){await response.body?.cancel();throw new VectorFault('speech-provider');}
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let total=0,body='';
  try {
    for(;;) {
      const part=await reader.read();
      if(part.done)break;
      total+=part.value.byteLength;
      if(total>8*1024*1024)throw new VectorFault('speech-response');
      body+=decoder.decode(part.value,{stream:true});
    }
  } finally {await reader.cancel().catch(()=>undefined);}
  const transcript=decodeSpeech(body+decoder.decode());
  if(!transcript || transcript.length>90000)throw new VectorFault('speech-response');
  return transcript;
}
