<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { JSONContent } from '@tiptap/core';
  import Icon from './Icon.svelte';
  let { insert, onPending, onVoice, voiceActive = false }: { insert: (asset: JSONContent) => void; onPending?: (pending: boolean) => void; onVoice?:()=>void; voiceActive?:boolean } = $props();
  type FileJob = { id: number; file: File; progress: number; state: 'queued' | 'uploading' | 'failed'; message?: string };
  let library = $state<{ id: string; filename: string; kind: string }[]>([]);
  let libraryPage = $state(1);
  let libraryMore = $state(false);
  let libraryError = $state('');
  let libraryDialog: HTMLDialogElement;
  async function loadLibrary(page: number) {
    libraryError = '';
    try {
      const response = await fetch('/api/attachments?p=' + page);
      if (!response.ok) throw new Error();
      const result = await response.json();
      library = result.items;
      libraryMore = result.more;
      libraryPage = page;
    } catch { libraryError = 'Не удалось открыть материалы.'; }
  }
  let source = $state<HTMLDialogElement>();
  let jobs = $state<FileJob[]>([]);
  let gallery: HTMLInputElement;
  let photo: HTMLInputElement;
  let movie: HTMLInputElement;
  let nextId = 0;
  let active: { id: number; request: XMLHttpRequest } | undefined;
  let disposed = false;
  $effect(() => onPending?.(jobs.some(({ state }) => state !== 'failed')));

  function patch(id: number, patch: Partial<FileJob>) {
    jobs = jobs.map((job) => job.id === id ? { ...job, ...patch } : job);
  }

  function cancel(id: number) {
    if (active?.id === id) active.request.abort();
    jobs = jobs.filter((job) => job.id !== id);
  }

  function runNext() {
    if (active || disposed) return;
    const job = jobs.find(({ state }) => state === 'queued');
    if (!job) return;
    const request = new XMLHttpRequest();
    active = { id: job.id, request };
    patch(job.id, { state: 'uploading' });
    request.open('POST', '/api/attachments');
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    request.setRequestHeader('X-Intra-Filename', encodeURIComponent(Array.from(job.file.name).slice(0, 120).join('')));
    request.responseType = 'json';
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) patch(job.id, { progress: Math.round(event.loaded * 100 / event.total) });
    };
    request.onload = () => {
      if (disposed) return;
      if (request.status === 201 && request.response?.id) {
        const asset = request.response;
        insert({ type: 'attachment', attrs: { id: asset.id, kind: asset.kind, label: asset.filename } });
        jobs = jobs.filter(({ id }) => id !== job.id);
      } else {
        patch(job.id, { state: 'failed', message: request.response?.message ?? 'Файл не загружен.' });
      }
    };
    request.onerror = () => patch(job.id, { state: 'failed', message: 'Связь прервана. Можно повторить.' });
    request.onloadend = () => { active = undefined; queueMicrotask(runNext); };
    request.send(job.file);
  }

  function pick(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const added = Array.from(input.files ?? []).map((file): FileJob => {
      const valid = file.size > 0 && file.size <= 200 * 1024 * 1024;
      return { file, id: ++nextId, progress: 0, state: valid ? 'queued' : 'failed',
        message: valid ? undefined : 'Выберите файл размером до 200 МБ.' };
    });
    input.value = '';
    jobs = [...jobs, ...added];
    runNext();
  }

  function select(input: HTMLInputElement) { source?.close(); input.click(); }

  onDestroy(() => { disposed = true; active?.request.abort(); onPending?.(false); });
</script>

<div class="attachment-picker">
  <button class="icon-button attachment-trigger" type="button" aria-label="Добавить вложение" aria-haspopup="dialog" onclick={() => source?.showModal()}>
    <Icon name="clip" size={23} />
  </button>
  <input hidden type="file" accept="image/*,video/*" multiple bind:this={gallery} onchange={pick} />
  <input hidden type="file" accept="image/*" capture="environment" bind:this={photo} onchange={pick} />
  <input hidden type="file" accept="video/*" capture="environment" bind:this={movie} onchange={pick} />
</div>
<dialog class="context-sheet source-sheet" bind:this={source} aria-label="Источник вложения">
  <header><h2>Вложение</h2><button class="quiet" onclick={() => source?.close()}>Закрыть</button></header>
  <div class="context-options">
    <button onclick={() => select(gallery)}>Фото и видео из галереи</button>
    <button onclick={() => select(photo)}>Снять фото</button>
    <button onclick={() => select(movie)}>Снять видео</button>
    {#if onVoice}<button disabled={voiceActive} onclick={()=>{source?.close();onVoice?.();}}><Icon name="microphone" size={18}/>Голосовой дневник</button>{/if}
    <button onclick={() => { source?.close(); libraryDialog.showModal(); void loadLibrary(1); }}>Из материалов</button>
  </div>
</dialog>
<dialog class="context-sheet" bind:this={libraryDialog} aria-label="Из материалов">
  <header><h2>Материалы</h2><button class="quiet" onclick={() => libraryDialog.close()}>Закрыть</button></header>
  {#if libraryError}<p class="library-alert" role="alert">{libraryError}</p>{/if}
  {#if !library.length && !libraryError}<p class="library-empty">Файлов пока нет.</p>{/if}
  <div class="context-options">
    {#each library as asset (asset.id)}
      <button onclick={() => {
        insert({ type: 'attachment', attrs: { id: asset.id, kind: asset.kind, label: asset.filename } });
        libraryDialog.close();
      }}>{asset.filename}</button>
    {/each}
  </div>
  {#if libraryPage > 1}<button class="quiet" onclick={() => loadLibrary(libraryPage - 1)}>Назад</button>{/if}
  {#if libraryMore}<button class="quiet" onclick={() => loadLibrary(libraryPage + 1)}>Далее</button>{/if}
</dialog>
{#if jobs.length}
  <ul class="upload-jobs" aria-label="Загрузка вложений">
    {#each jobs as job (job.id)}
      <li><span>{job.file.name}</span>
        {#if job.state === 'failed'}
          <span role="alert">{job.message}</span>
          {#if job.file.size > 0 && job.file.size <= 200 * 1024 * 1024}
            <button type="button" class="quiet" onclick={() => { patch(job.id, { state: 'queued', progress: 0, message: undefined }); runNext(); }}>Повторить</button>
          {/if}
        {:else}
          <progress aria-label={'Загрузка ' + job.file.name} max="100" value={job.progress}></progress>
        {/if}
        <button type="button" class="quiet" aria-label={(job.state === 'failed' ? 'Убрать ' : 'Отменить загрузку ') + job.file.name}
          onclick={() => cancel(job.id)}>{job.state === 'failed' ? 'Убрать' : 'Отменить'}</button>
      </li>
    {/each}
  </ul>
{/if}
