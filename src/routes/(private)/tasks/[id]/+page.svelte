<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import type { PageProps } from './$types';
  import { change } from '../../../../lib/library/client';
  import Connections from '../../../../lib/components/Connections.svelte';
  import DeleteConfirmation from '../../../../lib/components/DeleteConfirmation.svelte';
  import Icon from '../../../../lib/components/Icon.svelte';
  import TaskList from '../../../../lib/components/TaskList.svelte';
  import TaskEditor from '../../../../lib/components/TaskEditor.svelte';
  let { data }: PageProps = $props();
  let dialog = $state<HTMLDialogElement>();
  let confirm = $state<'trash' | 'erase'>();
  let error = $state('');
  let busy = $state(false);
  const labels = [['todo','К выполнению'],['doing','В работе'],['done','Выполнена']];
  const priorities = ['Обычный','Низкий','Средний','Высокий'];
  async function mutate(command: Record<string, unknown>, destination?: string) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await change({ id:data.task.id,...command });
      if (dialog?.open) dialog.close();
      if (destination) await goto(destination, { invalidateAll:true });
      else await invalidateAll();
    } catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
</script>
<svelte:head><title>INTRA · {data.task.title}</title></svelte:head>
<a class="back" href={data.task.state === 'active' ? data.returnTo : '/' + data.task.state}><Icon name="back" size={19} />{data.task.state === 'active' ? 'Задачи' : data.task.state === 'trash' ? 'Корзина' : 'Архив'}</a>
<div class="page-heading section-heading library-heading">
  <h1>{data.task.title}</h1>
  <div class="library-utilities">
    {#if data.task.state !== 'trash'}
      <TaskEditor item={data.task} timezone={data.task.timezone} />
      <Connections object={{ kind:'task',id:data.task.id }} />
    {/if}
    <button class="icon-button" aria-label="Действия с задачей" onclick={() => { confirm = undefined; dialog?.showModal(); }}><Icon name="more" size={20} /></button>
  </div>
</div>
{#if data.task.due_day}<p class="task-meta">{data.task.due_day}{data.task.due_at === null ? '' : ' · ' + new Intl.DateTimeFormat('ru',{ timeZone:data.task.timezone,timeStyle:'short' }).format(data.task.due_at)}</p>
{:else}<p class="task-meta">Без срока</p>{/if}
<p class="task-meta">Приоритет · {priorities[data.task.priority]}</p>
{#if data.task.description}<p class="task-description">{data.task.description}</p>{/if}
{#if data.task.state === 'active'}
  <label class="stack-form task-status">Статус<select value={data.task.status} disabled={busy}
    onchange={(event) => mutate({ action:'taskStatus',status:event.currentTarget.value })}>
    {#each labels as [value,label] (value)}<option {value}>{label}</option>{/each}
  </select></label>
{/if}
{#if data.parent?.state === 'active'}<a class="quiet" href={'/tasks/' + data.parent.id}>Родительская задача · {data.parent.title}</a>{/if}
{#if data.task.state === 'active'}
  <section class="library-block"><div class="library-heading"><h2>Подзадачи · {data.children.filter((child) => child.status === 'done').length}/{data.children.length}</h2>
    <TaskEditor parent={data.task.id} timezone={data.task.timezone} /></div>
    <TaskList items={data.children} timezone={data.task.timezone} />
  </section>
{/if}
{#if error && !dialog?.open}<p role="alert">{error}</p>{/if}
<dialog class="context-sheet" bind:this={dialog} aria-label="Действия с задачей">
  <header><h2>{data.task.title}</h2><button class="icon-button" aria-label="Закрыть" onclick={() => dialog?.close()}><Icon name="close" /></button></header>
  {#if confirm}
    <DeleteConfirmation message={confirm === 'erase' ? 'Задача будет удалена окончательно.' : 'Задачу можно восстановить из корзины.'} {busy} delay={0}
      oncancel={() => dialog?.close()} onconfirm={() => confirm === 'erase'
        ? mutate({ action:'taskErase',confirm:true },'/trash') : mutate({ action:'taskState',state:'trash' },data.task.state === 'archive' ? '/archive' : data.returnTo)} />
  {:else}
    <div class="context-options">
      {#if data.task.state === 'active'}
        <button onclick={() => mutate({ action:'taskPin',pinned:!data.task.pinned })}><Icon name="pin" />{data.task.pinned ? 'Открепить' : 'Закрепить'}</button>
        <button onclick={() => mutate({ action:'taskState',state:'archive' },'/archive')}><Icon name="archive" />В архив</button>
      {:else}<button onclick={() => mutate({ action:'taskState',state:'active' })}><Icon name="back" />Восстановить</button>{/if}
      <button class="danger-action" onclick={() => confirm = data.task.state === 'trash' ? 'erase' : 'trash'}><Icon name="trash" />{data.task.state === 'trash' ? 'Удалить окончательно' : 'Удалить'}</button>
    </div>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</dialog>
