<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import { change } from '../../../../../lib/library/client';
  import Icon from '../../../../../lib/components/Icon.svelte';
  import MaterialPreview from '../../../../../lib/components/MaterialPreview.svelte';
  import DeleteConfirmation from '../../../../../lib/components/DeleteConfirmation.svelte';
  import Connections from '../../../../../lib/components/Connections.svelte';
  import type { PageProps } from './$types';
  let {data}:PageProps = $props();
  let dialog = $state<HTMLDialogElement>(null!);
  let mode = $state('edit');
  let title = $state('');
  let description = $state('');
  let source = $state('');
  let url = $state('');
  let authors = $state('');
  let doi = $state('');
  let published = $state('');
  let error = $state('');
  let busy = $state(false);
  const back = $derived(data.item.state === 'trash' ? '/trash' : data.current ? '/materials?folder=' + data.current.id : '/materials');
  function open(next:string) {
    ({title,description,source,authors,doi,published} = data.item);
    url = data.item.url ?? '';
    mode = next; error = ''; dialog.showModal();
  }
  async function mutate(command:Record<string,unknown>, {close = true,leave = false} = {}) {
    if (busy) return;
    busy = true;
    try {
      await change({...command,id:data.item.id});
      if (close) dialog?.close();
      if (leave) await goto(back,{invalidateAll:true});
      else await invalidateAll();
    } catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
</script>

<svelte:head><title>INTRA · {data.item.title}</title></svelte:head>
<a class="back" href={back}><Icon name="back" size={18} />{data.item.state === 'trash' ? 'Корзина' : data.current?.name ?? 'Материалы'}</a>
<div class="library-heading page-heading"><h1>{data.item.title}</h1>
  <div class="library-utilities">
    {#if data.item.state !== 'trash'}
      <Connections object={{kind:'material',id:data.item.id}} />
      <button class="icon-button" aria-label="Редактировать" onclick={() => open('edit')}><Icon name="edit" /></button>
    {/if}
    <button class="icon-button" aria-label="Действия с материалом" onclick={() => open('menu')}><Icon name="more" /></button>
  </div>
</div>
<MaterialPreview item={data.item} />
{#if data.item.description}<p class="task-description">{data.item.description}</p>{/if}
{#each [data.item.source,data.item.authors,data.item.doi,data.item.published].filter(Boolean) as field}
  <p class="task-meta">{field}</p>
{/each}
{#if data.item.url}<a class="material-result" href={data.item.url} target="_blank" rel="noopener noreferrer">{data.item.url}</a>{/if}
{#if data.item.asset_id}
  <p class="task-meta">{data.item.filename} · {Math.ceil((data.item.size ?? 0)/1024)} КБ</p>
  <a class="quiet" href={'/media/'+data.item.asset_id+'?download=1'}>Скачать</a>
{/if}
{#if error && !dialog?.open}<p role="alert">{error}</p>{/if}
<dialog class="context-sheet" aria-label="Действия с материалом" bind:this={dialog}>
  <header><h2>{data.item.title}</h2><button class="icon-button" aria-label="Закрыть" onclick={() => dialog.close()}><Icon name="close" /></button></header>
  {#if mode === 'menu'}
    <div class="context-options">
      {#if data.item.state === 'trash'}
        <button onclick={() => mutate({action:'materialState',state:'active'},{leave:true})}><Icon name="back" />Восстановить</button>
      {:else}
        <button onclick={() => mode='places'}><Icon name="layers" />Размещение в папках</button>
      {/if}
      <button class="danger-action" onclick={() => mode='delete'}><Icon name="trash" />{data.item.state === 'trash' ? 'Удалить окончательно' : 'Удалить'}</button>
    </div>
  {:else if mode === 'places'}
    <div class="stack-form">
      {#each data.folders.filter((folder) => folder.category !== data.item.category) as folder (folder.id)}
        <label><input type="checkbox" checked={data.places.includes(folder.id)} disabled={busy}
          onchange={(event) => mutate({action:'materialPlace',folder:folder.id,placed:event.currentTarget.checked},{close:false})} />{folder.name}</label>
      {/each}
    </div>
  {:else if mode === 'delete'}
    <DeleteConfirmation delay={0} message={data.item.state === 'trash' ? 'Удалить материал окончательно? Вложения заметок сохраняются.' : 'Материал можно восстановить из корзины.'} {busy}
      oncancel={() => dialog.close()} onconfirm={() => mutate(data.item.state === 'trash' ? {action:'materialErase',confirm:true} : {action:'materialState',state:'trash'},{leave:true})} />
  {:else}
    <form class="stack-form" onsubmit={(event) => {event.preventDefault(); void mutate({action:'materialSave',title,description,source,url:url || undefined,authors,doi,published});}}>
      <label>Название<input bind:value={title} maxlength="180" required /></label>
      <label>Описание<textarea bind:value={description} rows="3"></textarea></label>
      {#if data.item.category === 'link'}<label>Адрес<input type="url" bind:value={url} required /></label>{/if}
      <label>Источник<input bind:value={source} maxlength="180" /></label>
      <details><summary>Научные метаданные</summary><div class="stack-form">
        <label>Авторы<input bind:value={authors} maxlength="180" /></label>
        <label>DOI<input bind:value={doi} maxlength="180" /></label>
        <label>Дата публикации<input bind:value={published} maxlength="180" /></label>
      </div></details>
      <button class="quiet" disabled={busy}>Сохранить</button>
    </form>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</dialog>
