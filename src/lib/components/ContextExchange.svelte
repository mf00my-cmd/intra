<script lang="ts">
  import { vectorAction } from '../library/vector-client';
  let {kind,id}:{kind:string;id:string}=$props();
  let redacted=$state(true), preview=$state(''), format=$state('json'), error=$state(''), status=$state('');
  let document=$state<Record<string,unknown>>();
  function render() {
    if (!document) return;
    if (format==='json') { preview=JSON.stringify(document,null,2); return; }
    const heading=format==='md'?'## ':'';
    preview=String(document.title)+'\n\n'+Object.entries(document).filter(([key,value])=>key!=='title' && value!=null)
      .map(([key,value])=>heading+key+'\n'+(typeof value==='string'?value:JSON.stringify(value,null,2))).join('\n\n');
  }
  async function show() {
    error=''; status='';
    try {document=await vectorAction({action:'exportContext',ref:{kind,id},redacted});render();}
    catch (reason) {error=(reason as Error).message;}
  }
  async function copy() {
    try {await navigator.clipboard.writeText(preview);status='Скопировано.';}
    catch {status='Выделите текст, чтобы скопировать его вручную.';}
  }
  function download() {
    const url=URL.createObjectURL(new Blob([preview],{type:'text/plain;charset=utf-8'}));
    const anchor=window.document.createElement('a');anchor.href=url;anchor.download='intra-context.'+format;anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
</script>
<details class="library-block">
  <summary>Передать контекст</summary>
  <p class="task-meta">По умолчанию удалены личный текст, имена и идентификаторы. Проверьте предпросмотр перед передачей.</p>
  <label><input type="checkbox" bind:checked={redacted} onchange={()=>{preview='';document=undefined;}} /> Обезличенный вариант</label>
  <button class="quiet" onclick={show}>Предпросмотр</button>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if preview}
    <label>Формат <select bind:value={format} onchange={render}><option value="json">JSON</option><option value="md">Markdown</option><option value="txt">TXT</option></select></label>
    <textarea readonly rows="12" aria-label="Предпросмотр контекста" value={preview}></textarea>
    <button class="quiet" onclick={copy}>Скопировать</button>
    <button class="quiet" onclick={download}>Скачать</button>
  {/if}
  {#if status}<p role="status">{status}</p>{/if}
</details>
<style>textarea{display:block;width:100%;margin-block:.7rem;resize:vertical} label{display:block;margin-block:.5rem}</style>
