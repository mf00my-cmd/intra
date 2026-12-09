<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import type { PageProps } from './$types';
  import type { Folder } from '../../../lib/server/materials';
  import Icon from '../../../lib/components/Icon.svelte';
  import IconPicker from '../../../lib/components/IconPicker.svelte';
  import MaterialPreview from '../../../lib/components/MaterialPreview.svelte';
  import DeleteConfirmation from '../../../lib/components/DeleteConfirmation.svelte';
  import { change } from '../../../lib/library/client';
  let {data}:PageProps = $props();
  let dialog = $state<HTMLDialogElement>(null!);
  let mode = $state('folder');
  let chosen = $state<Folder>();
  let name = $state('');
  let icon = $state('other');
  let parent = $state('');
  let url = $state('');
  let description = $state('');
  let source = $state('');
  let files = $state<FileList>();
  let status = $state('');
  let busy = $state(false);
  let progress = $state(0);
  let transfer:XMLHttpRequest|undefined;
  const path = (id?:string|null) => id ? '/materials?folder=' + encodeURIComponent(id) : '/materials';
  const children = $derived(data.folders.filter((folder) => folder.parent_id === (data.current?.id ?? null) && (data.current || !folder.category || folder.count > 0)));
  const gallery = $derived(data.current?.category === 'photo' || data.current?.category === 'gif');
  function open(next:string,folder?:Folder) {
    mode = next;
    chosen = folder;
    name = folder?.name ?? '';
    icon = folder?.icon ?? 'other';
    parent = folder?.parent_id ?? data.current?.id ?? '';
    status = ''; url = ''; description = ''; source = ''; files = undefined; progress = 0;
    dialog.showModal();
  }
  async function mutate(command:Record<string,unknown>, destination?:string) {
    if (busy) return;
    busy = true;
    status = '';
    try {
      await change(command);
      if (destination) await goto(destination,{invalidateAll:true});
      else await invalidateAll();
      if (dialog.open) dialog.close();
    } catch (reason) { status = (reason as Error).message; }
    finally { busy = false; }
  }
  async function upload(file:File) {
    return await new Promise<{id:string}>((resolve,reject) => {
      const xhr = new XMLHttpRequest();
      transfer = xhr;
      xhr.open('POST','/api/attachments?library=1');
      xhr.setRequestHeader('Content-Type','application/octet-stream');
      xhr.setRequestHeader('X-Intra-Filename',encodeURIComponent(file.name));
      xhr.responseType = 'json';
      xhr.upload.onprogress = (event) => { if (event.lengthComputable) progress = Math.round(event.loaded * 100 / event.total); };
      xhr.onload = () => xhr.status === 201 ? resolve(xhr.response) : reject(new Error(xhr.response?.message ?? 'Загрузка не завершена.'));
      xhr.onerror = () => reject(new Error('Связь с сервером потеряна.'));
      xhr.onabort = () => reject(new Error('Загрузка отменена.'));
      xhr.send(file);
    });
  }
  async function add(event:SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (mode === 'link') {
      await mutate({action:'materialSave',folder:data.current?.id,title:name,url,description,source});
      return;
    }
    busy = true;
    status = '';
    try {
      for (const file of Array.from(files ?? [])) {
        progress = 0;
        const asset = await upload(file);
        await change({action:'materialSave',asset:asset.id,folder:data.current?.id,
          category:data.current?.category === 'book' ? 'book' : undefined,title:file.name.slice(0,180)});
      }
      dialog.close();
    } catch (reason) { status = (reason as Error).message; }
    finally { transfer = undefined; busy = false; await invalidateAll(); }
  }
</script>

<svelte:head><title>INTRA · {data.current?.name ?? 'Материалы'}</title></svelte:head>
{#if data.current}<a class="back" href={data.current ? path(data.current.parent_id) : '/'}><Icon name="back" size={18} />{data.current ? data.folders.find((folder) => folder.id === data.current?.parent_id)?.name ?? 'Материалы' : 'Главная'}</a>{/if}
<h1 class="materials-heading" class:sr-only={!data.current}>{data.current?.name ?? 'Материалы'}</h1>
{#if status && !dialog?.open}<p role="alert">{status}</p>{/if}
<div class="material-grid material-collections" aria-label="Папки и категории">
  {#each children as folder (folder.id)}
    <div class="material-tile">
      <a href={path(folder.id)}><Icon name={folder.icon} size={24} /><strong>{folder.name}</strong><small>{folder.count}</small></a>
      <button class="icon-button" aria-label={'Действия · '+folder.name} onclick={() => open('menu',folder)}><Icon name="more" size={17} /></button>
    </div>
  {/each}
</div>
<button class="material-add" onclick={() => open('file')}><Icon name="plus" />Добавить материал</button>
<details class="material-manage"><summary>Управление папками</summary>
  <button class="quiet" onclick={() => open('folder')}><Icon name="plus" size={18} />Новая папка</button>
  {#each data.folders.filter(folder=>!data.current && folder.parent_id===null && folder.category && folder.count===0) as folder (folder.id)}
    <div class="empty-folder-row"><a href={path(folder.id)}>{folder.name}</a><button class="icon-button" aria-label={'Действия · '+folder.name} onclick={()=>open('menu',folder)}><Icon name="more" size={17}/></button></div>
  {/each}
</details>
{#if data.hidden.length}
  <details class="library-block"><summary>Скрытые папки</summary>
    {#each data.hidden as folder (folder.id)}
      <button class="back task-create" onclick={() => mutate({action:'folderState',id:folder.id,state:'active'})}><Icon name="eye" />{folder.name}</button>
    {/each}
  </details>
{/if}
{#if data.items.items.length}
  <div class:material-grid={gallery} class="material-contents" aria-label="Материалы папки">
    {#each data.items.items as item (item.id)}
      <a class="material-result" href={'/materials/item/' + item.id + '?folder=' + data.current?.id}>
        {#if gallery}<MaterialPreview {item} thumbnail />{/if}<strong>{item.title}</strong>
        {#if !gallery && item.mime}<small>{item.mime} · {Math.ceil((item.size ?? 0)/1024)} КБ</small>{/if}
      </a>
    {/each}
  </div>
  <div class="library-utilities">
    {#if data.page > 1}<a class="quiet" href={path(data.current?.id) + '&p=' + (data.page - 1)}>Назад</a>{/if}
    {#if data.items.more}<a class="quiet" href={path(data.current?.id) + '&p=' + (data.page + 1)}>Дальше</a>{/if}
  </div>
{/if}
{#if data.legacy}<a class="back" href="/materials/notes">Прежние записи раздела</a>{/if}

<dialog class="context-sheet" aria-label={chosen?.name ?? (mode === 'folder' ? 'Новая папка' : 'Добавить материал')} bind:this={dialog}
  oncancel={(event) => { if(busy) event.preventDefault(); }}>
  <header><h2>{chosen?.name ?? (mode === 'folder' ? 'Новая папка' : 'Добавить материал')}</h2>
    <button class="icon-button" aria-label="Закрыть" disabled={busy} onclick={() => dialog.close()}><Icon name="close" /></button></header>
  {#if mode === 'menu' && chosen}
    {@const folder = chosen}
    <div class="context-options">
      <button onclick={() => mutate({action:'folderPin',id:folder.id,pinned:!folder.pinned})}><Icon name="pin" />{folder.pinned ? 'Открепить' : 'Закрепить'}</button>
      {#if !folder.category}<button onclick={() => mode = 'folder'}><Icon name="edit" />Изменить папку</button>{/if}
      <button onclick={() => mutate({action:'folderOrder',id:folder.id,direction:'up'})}><Icon name="sort-direction" />Выше</button>
      <button onclick={() => mutate({action:'folderOrder',id:folder.id,direction:'down'})}><Icon name="sort-direction" />Ниже</button>
      <button onclick={() => mutate({action:'folderState',id:folder.id,state:'hidden'})}><Icon name="eyeOff" />Скрыть</button>
      {#if !folder.category}<button class="danger-action" onclick={() => mode='delete'}><Icon name="trash" />Удалить</button>{/if}
    </div>
  {:else if mode === 'delete' && chosen}
    <DeleteConfirmation message="Папку и подпапки можно восстановить из корзины. Оригиналы материалов сохранятся." {busy}
      oncancel={() => dialog.close()} onconfirm={() => mutate({action:'folderState',id:chosen?.id,state:'trash'})} />
  {:else if mode === 'folder'}
    <form class="stack-form" onsubmit={(event) => {event.preventDefault(); void mutate({action:'folderSave',id:chosen?.id,parent:parent||null,name,icon});}}>
      <label>Название<input bind:value={name} maxlength="80" required /></label>
      {#if chosen}
        <label>Расположение<select bind:value={parent}><option value="">Библиотека</option>
          {#each data.folders.filter((folder) => folder.id !== chosen?.id) as folder (folder.id)}<option value={folder.id}>{folder.name}</option>{/each}
        </select></label>
      {/if}
      <IconPicker bind:value={icon} />
      <button class="quiet" disabled={busy}>Сохранить</button>
    </form>
  {:else}
    <nav class="library-tabs" aria-label="Источник материала">
      <button class="quiet" type="button" disabled={busy} aria-pressed={mode === 'file'} onclick={() => { mode='file'; files=undefined; }}>Документ</button>
      <button class="quiet" type="button" disabled={busy} aria-pressed={mode === 'gallery'} onclick={() => { mode='gallery'; files=undefined; }}>Галерея</button>
      <button class="quiet" type="button" disabled={busy} aria-pressed={mode === 'camera'} onclick={() => { mode='camera'; files=undefined; }}>Камера</button>
      <button class="quiet" type="button" disabled={busy} aria-pressed={mode === 'link'} onclick={() => mode='link'}>Ссылка</button>
    </nav>
    <form class="stack-form" onsubmit={add}>
      {#if mode === 'link'}
        <label>Название<input bind:value={name} maxlength="180" required /></label>
        <label>Адрес<input type="url" bind:value={url} required /></label>
        <label>Описание<textarea bind:value={description} rows="2"></textarea></label>
        <label>Источник<input bind:value={source} maxlength="180" /></label>
      {:else if mode === 'camera'}
        <label>Камера<input type="file" accept="image/*,video/*" capture="environment" bind:files required disabled={busy} /></label>
      {:else}
        <label>{mode === 'gallery' ? 'Фото и видео' : 'Файлы'}<input type="file" accept={mode === 'gallery' ? 'image/*,video/*' : undefined} multiple bind:files required disabled={busy} /></label>
      {/if}
      {#if busy && mode !== 'link'}
        <progress value={progress} max="100" aria-label="Загрузка"></progress>
        <button type="button" class="quiet" onclick={() => transfer?.abort()}>Отменить загрузку</button>
      {:else}<button class="quiet" disabled={busy}>Сохранить</button>{/if}
    </form>
  {/if}
  {#if status}<p role="alert">{status}</p>{/if}
</dialog>

<style>
.material-collections {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;}
.material-collections .material-tile {position:relative;background:#090909;border:1px solid #25231f;border-radius:20px;min-height:144px;}
.material-collections .material-tile a {position:relative;min-height:144px;padding:20px 16px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;gap:16px;color:#BAA578;}
.material-collections .material-tile a small {position:absolute;top:20px;right:48px;font-variant-numeric:tabular-nums;}
.material-collections .material-tile > button {width:48px;height:48px;}
.material-collections .material-tile strong {color:#f5f5f5;text-align:left;overflow-wrap:anywhere;}
.material-collections .material-tile small {color:#999;}
.material-add {display:flex;align-items:center;justify-content:center;gap:12px;width:100%;min-height:48px;margin-top:24px;border:0;border-radius:999px;background:#E7DCC6;color:#17140f;font-weight:650;}
.material-manage {margin-top:24px;color:#999;font-size:.85rem;}
.material-manage summary {min-height:48px;display:flex;align-items:center;cursor:pointer;}
.empty-folder-row {display:flex;align-items:center;justify-content:space-between;}
</style>
