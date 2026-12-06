<script lang="ts">
  import { page } from '$app/state';
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import type { Task } from '../server/tasks';
  import Icon from './Icon.svelte';
  let { items, timezone = 'Europe/Moscow' }: { items: Task[]; timezone?: string } = $props();
  let pending = $state('');
  let error = $state('');
  const priorities = ['','Низкий','Средний','Высокий'];
  const times = $derived(new Intl.DateTimeFormat('ru', { timeZone: timezone, hour: '2-digit', minute: '2-digit' }));
  async function toggle(item: Task) {
    if (pending) return;
    pending = item.id;
    error = '';
    try { await change({ action: 'taskStatus', id: item.id, status: item.status === 'done' ? 'todo' : 'done' }); await invalidateAll(); }
    catch (reason) { error = (reason as Error).message; }
    finally { pending = ''; }
  }
</script>

{#if items.length}
  <ul class="entry-list task-list">
    {#each items as item (item.id)}
      <li>
        {#if item.state === 'active'}
          <button type="button" class="icon-button task-check" aria-pressed={item.status === 'done'} disabled={Boolean(pending)}
            aria-label={(item.status === 'done' ? 'Вернуть в работу: ' : 'Завершить: ') + item.title} onclick={() => toggle(item)}>
            {#if item.status === 'done'}<Icon name="check" size={16} />{:else}<span aria-hidden="true"></span>{/if}
          </button>
        {/if}
        <a class="entry-link" class:task-done={item.status === 'done'} href={'/tasks/' + item.id + (page.url.pathname === '/tasks' ? '?return=' + encodeURIComponent(page.url.pathname + page.url.search) : '')}>
          <span><strong>{item.title}{#if item.pinned}<Icon name="pin" size={13} />{/if}</strong>
            <small>{[item.due_at === null ? item.due_day : times.format(item.due_at), priorities[item.priority],
              item.status === 'doing' ? 'В работе' : item.status === 'done' ? 'Выполнена' : ''].filter(Boolean).join(' · ')}</small>
          </span>
        </a>
      </li>
    {/each}
  </ul>
{/if}
{#if error}<p role="alert">{error}</p>{/if}
