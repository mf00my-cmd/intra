<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import type { ConnectionRelation, KnowledgeEdge, KnowledgeItem, ObjectRef } from '../library/connections';
  import Icon from './Icon.svelte';

  let { object, text = false }: { object: ObjectRef; text?: boolean } = $props();
  let dialog: HTMLDialogElement;
  let edges = $state<KnowledgeEdge[]>([]);
  let items = $state<KnowledgeItem[]>([]);
  let query = $state('');
  let message = $state('');
  let busy = $state(false);
  let mode = $state<'semantic' | 'include' | 'into'>('semantic');

  async function load(search = '') {
    busy = true;
    message = '';
    try {
      const params = new URLSearchParams({ object: object.id, kind: object.kind, q: search });
      const response = await fetch('/api/space?' + params);
      if (!response.ok) throw new Error('Не удалось загрузить связи.');
      const result = await response.json() as { edges: KnowledgeEdge[]; items: KnowledgeItem[] };
      edges = result.edges;
      items = result.items;
    } catch (error) { message = (error as Error).message; }
    finally { busy = false; }
  }

  function open() {
    edges = [];
    items = [];
    query = '';
    mode = 'semantic';
    dialog.showModal();
    void load();
  }

  async function update(item: KnowledgeItem, linked: boolean, relation: ConnectionRelation, into = false) {
    if (busy) return;
    busy = true;
    message = '';
    try {
      const selected: ObjectRef = { kind: item.kind, id: item.id };
      await change({ action: 'connection', source: into ? selected : object, target: into ? object : selected, relation, linked });
      await load(query.trim());
      await invalidateAll();
    } catch (error) { message = (error as Error).message; }
    finally { busy = false; }
  }

  function unavailable(item: KnowledgeItem) {
    if (mode === 'into' && item.kind !== 'section') return true;
    return edges.some((edge) => edge.kind === item.kind && edge.id === item.id && (mode === 'semantic'
      ? edge.relation === 'semantic'
      : edge.relation === 'inclusion' && edge.direction === (mode === 'into' ? 'in' : 'out')));
  }
</script>

<button class={text ? 'connection-text' : 'icon-button'} type="button" aria-label="Связи" title="Связи" aria-haspopup="dialog" onclick={open}>
  <Icon name="link" size={18} />{#if text}Связи{/if}
</button>
<dialog class="context-sheet knowledge-sheet" bind:this={dialog} aria-label="Связи">
  <header><h2>Связи</h2><button class="quiet" type="button" onclick={() => dialog.close()}>Закрыть</button></header>
  {#if edges.length}
    <ul class="entry-list" aria-label="Существующие связи">
      {#each edges as edge (edge.kind + edge.id + edge.relation + edge.direction)}
        <li>
          <a class="entry-link" href={edge.href} onclick={() => dialog.close()}>
            <span><strong>{edge.title}</strong><small>{edge.relation === 'semantic' ? 'Смысловая связь' : edge.direction === 'out' ? 'Включено сюда' : 'Включено в раздел'}</small></span>
          </a>
          <button type="button" class="icon-button" disabled={busy} aria-label={'Убрать связь с «' + edge.title + '»'}
            onclick={() => update(edge, false, edge.relation, edge.relation === 'inclusion' && edge.direction === 'in')}><Icon name="close" size={16} /></button>
        </li>
      {/each}
    </ul>
  {/if}
  <form class="stack-form" onsubmit={(event) => { event.preventDefault(); void load(query.trim()); }}>
    <label>Действие<select bind:value={mode}>
      <option value="semantic">Связать по смыслу</option>
      {#if object.kind === 'section'}<option value="include">Включить в этот раздел</option>{/if}
      <option value="into">Включить в другой раздел</option>
    </select></label>
    <div class="search-bar">
      <input type="search" aria-label="Поиск объектов" placeholder="Название или текст заметки" bind:value={query} maxlength="180" required />
      <button class="quiet" disabled={busy}>Найти</button>
    </div>
  </form>
  <div class="context-options">
    {#each items.filter((item) => !unavailable(item)) as item (item.kind + item.id)}
      <button disabled={busy} onclick={() => update(item, true, mode === 'semantic' ? 'semantic' : 'inclusion', mode === 'into')}>
        <Icon name={item.kind === 'section' ? 'other' : item.kind === 'task' ? 'tasks' : 'notes'} size={18} />{item.title}
      </button>
    {/each}
  </div>
  {#if message}<p role="alert" class="library-alert">{message}</p>{/if}
</dialog>
