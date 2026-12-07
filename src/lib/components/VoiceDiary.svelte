<script lang="ts">
  import {onDestroy,onMount} from 'svelte';
  import {clearVoiceDraft,readVoiceDraft,writeVoiceDraft} from '../library/drafts';
  let {entry,draftKey,onInsert,onActivity}:{entry:string;draftKey:string;onInsert:(text:string)=>void;onActivity:(active:boolean)=>void}=$props();
  type Job={id:string;state:string;transcript:string|null;corrected:string|null;error:string|null;retained:number};
  let enabled=$state(false), consent=$state(false), keep=$state(false), status=$state(''), error=$state('');
  let restored=$state(false), persisting=$state(false);
  let recording=$state<'idle'|'recording'|'paused'>('idle'), busy=$state(false), time=$state(0), level=$state(0);
  let jobs=$state<Job[]>([]), local=$state<Blob>(), recorder:MediaRecorder|undefined, stream:MediaStream|undefined;
  let audio:AudioContext|undefined, timer:ReturnType<typeof setInterval>|undefined, ended=false, discard=false;
  let begin=0, elapsed=0,uploadId='';
  const endpoint=$derived('/api/voice?entry='+encodeURIComponent(entry));
  const labels:Record<string,string>={ready:'Ожидает обработки',running:'Передача аудио',submitted:'Распознавание речи',transcribed:'Подготовка текста',done:'Готово',failed:'Нужно повторить обработку'};
  async function sync() {
    try {
      const response=await fetch(endpoint);
      if(response.ok){const result=await response.json();enabled=result.enabled;jobs=result.jobs;}
    } catch { /* A stopped connection does not discard saved voice drafts. */ }
  }
  onMount(()=>{
    void sync();
    void readVoiceDraft(entry,draftKey).then((draft)=>{
      if(!draft || ended)return;
      local=draft.blob;uploadId=draft.id;keep=draft.keep;consent=false;restored=true;
    }).catch(()=>undefined);
    const polling=setInterval(()=>{if(jobs.some(({state})=>!['done','failed'].includes(state)))void sync();},4000);
    return ()=>clearInterval(polling);
  });
  $effect(()=>onActivity(recording!=='idle' || busy || persisting));
  function release() {
    clearInterval(timer);timer=undefined;
    stream?.getTracks().forEach((track)=>track.stop());
    stream=undefined;
    if(audio && audio.state!=='closed')void audio.close().catch(()=>undefined);
    audio=undefined;level=0;
  }
  onDestroy(()=>{ended=true;discard=true;onActivity(false);if(recorder && recorder.state!=='inactive')recorder.stop();release();});
  async function send() {
    if(!local || busy || !consent)return;
    busy=true;error='';
    try {
      const response=await fetch(endpoint,{method:'POST',body:local,
        headers:{'Content-Type':local.type,'X-INTRA-Voice-Consent':'yes','X-INTRA-Voice-Id':uploadId,'X-INTRA-Voice-Keep':keep?'yes':'no'}});
      const result=await response.json();
      if(!response.ok)throw new Error(result.message);
      local=undefined;restored=false;void clearVoiceDraft(entry).catch(()=>undefined);status='Аудио сохранено. Вектор подготовит текст.';await sync();
    } catch(reason){error=(reason as Error).message || 'Передача прервалась. Аудио осталось в редакторе.';}
    finally{busy=false;}
  }
  async function start() {
    if(!consent || busy || local)return;
    error='';status='';busy=true;
    try {
      if(!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder==='undefined')throw new Error('Браузер не поддерживает запись микрофона.');
      const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find((type)=>MediaRecorder.isTypeSupported(type));
      if(!mime)throw new Error('Браузер не поддерживает необходимый формат аудио.');
      const opened=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}});
      if(ended){opened.getTracks().forEach((track)=>track.stop());return;}
      stream=opened;
      recorder=new MediaRecorder(stream,{mimeType:mime,audioBitsPerSecond:48000});
      discard=false;elapsed=0;time=0;begin=Date.now();
      const chunks:Blob[]=[];
      let bytes=0;
      recorder.ondataavailable=(event)=>{
        if(event.data.size){chunks.push(event.data);bytes+=event.data.size;}
        if(bytes>=11*1024*1024 && recorder?.state!=='inactive')stop(false);
      };
      recorder.onstop=()=>{
        const type=recorder?.mimeType || mime;
        release();recording='idle';
        if(!discard && !ended && chunks.length){
          const blob=new Blob(chunks,{type});local=blob;uploadId=crypto.randomUUID();restored=false;persisting=true;
          void writeVoiceDraft(entry,draftKey,{id:uploadId,blob,keep}).catch(()=>{
            status='Локальное хранилище недоступно. Аудио можно скачать из открытого редактора.';
          }).finally(()=>{persisting=false;if(!ended)void send();});
        }
      };
      recorder.onerror=()=>{error='Запись прервана. Доступная часть будет сохранена.';stop(false);};
      recorder.start(1000);recording='recording';
      let meter:AnalyserNode|undefined;
      try {
        audio=new AudioContext();
        meter=audio.createAnalyser();meter.fftSize=256;
        audio.createMediaStreamSource(stream).connect(meter);
      } catch { /* Timer and recorder work if the analyser is unavailable. */ }
      const samples=new Uint8Array(256);
      timer=setInterval(()=>{
        if(recording!=='recording')return;
        time=Math.floor((elapsed+Date.now()-begin)/1000);
        if(meter){meter.getByteTimeDomainData(samples);level=Math.min(100,Math.max(...samples.map((sample)=>Math.abs(sample-128)))*2);}
        if(time>=900)stop(false);
      },150);
    } catch(reason){release();error=(reason as Error).name==='NotAllowedError'?'Разрешите доступ к микрофону.':(reason as Error).message;}
    finally{busy=false;}
  }
  function pause() {
    if(recorder?.state==='recording'){elapsed+=Date.now()-begin;recorder.pause();recording='paused';level=0;}
    else if(recorder?.state==='paused'){begin=Date.now();recorder.resume();recording='recording';}
  }
  function stop(cancel:boolean) {
    discard=cancel;
    if(recorder && recorder.state!=='inactive')recorder.stop();
    recording='idle';
    if(cancel)status='Запись отменена.';
  }
  async function control(action:string,id:string) {
    const response=await fetch(endpoint+'&'+new URLSearchParams({action,id}),{method:'POST'});
    if(!response.ok)error='Не удалось изменить голосовой черновик.';
    await sync();
  }
  function download() {
    if(!local)return;
    const url=URL.createObjectURL(local),anchor=document.createElement('a');
    anchor.href=url;anchor.download='voice-draft';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1200);
  }
</script>
<section class="library-block voice-diary" aria-label="Голосовой дневник">
  {#if !enabled}<p class="task-meta">SpeechKit не настроен или недоступен.</p>{/if}
  {#if enabled && recording==='idle' && !local}
    <label><input type="checkbox" bind:checked={consent} /> Отправить запись в Yandex SpeechKit для распознавания</label>
    <label><input type="checkbox" bind:checked={keep} /> Оставить исходное аудио после обработки</label>
    <button class="quiet" disabled={!consent || busy} onclick={start}>Начать запись</button>
  {:else if recording!=='idle'}
    <p role="status">{recording==='paused'?'Пауза':'Запись'} · {Math.floor(time/60)}:{String(time%60).padStart(2,'0')}</p>
    <meter min="0" max="100" value={level} aria-label="Уровень звука"></meter>
    <div class="library-utilities"><button class="quiet" onclick={pause}>{recording==='paused'?'Продолжить':'Пауза'}</button>
      <button class="quiet" onclick={()=>stop(false)}>Завершить</button><button class="quiet" onclick={()=>stop(true)}>Отмена</button></div>
  {/if}
  {#if local}<p>Аудио ещё в редакторе.</p>
    {#if restored}<label><input type="checkbox" bind:checked={consent} /> Разрешить отправку восстановленной записи</label>{/if}
    <div class="library-utilities"><button class="quiet" disabled={busy || persisting || !consent || !enabled} onclick={send}>Повторить отправку</button>
    <button class="quiet" onclick={download}>Скачать копию</button>
    <button class="quiet" disabled={busy} onclick={()=>{local=undefined;void clearVoiceDraft(entry).catch(()=>undefined);}}>Удалить локальную копию</button></div>{/if}
  {#if status}<p role="status">{status}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#each jobs as job (job.id)}
    <article class="vector-card"><small>{labels[job.state]}{job.error?' · исходные данные сохранены':''}</small>
      {#if job.corrected || job.transcript}<button class="quiet" onclick={()=>onInsert(job.corrected ?? job.transcript ?? '')}>Вставить текст</button>{/if}
      {#if job.transcript}<details><summary>Оригинальная расшифровка</summary><p>{job.transcript}</p></details>{/if}
      <div class="library-utilities">
        {#if job.state==='failed' && enabled}<button class="quiet" onclick={()=>control('retry',job.id)}>Повторить</button>{/if}
        {#if job.retained}<a class="quiet" href={endpoint+'&audio='+job.id}>Скачать аудио</a>{/if}
        <button class="quiet" onclick={()=>{if(confirm('Удалить голосовой черновик?'))void control('delete',job.id);}}>Удалить черновик</button>
      </div>
    </article>
  {/each}
</section>
<style>
.voice-diary>label{display:block;margin:.65rem 0}.voice-diary meter{display:block;width:100%;margin:.5rem 0}
.voice-diary article p{overflow-wrap:anywhere;white-space:pre-wrap}
</style>
