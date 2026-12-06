<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import { entryPath, entryTitle, sectionName } from '../library/model';
  import type { EntrySummary, Section } from '../library/model';
  import Icon from './Icon.svelte';
  let { item, sections, manual = false, pinScope, direct = undefined, onedit, onfocus, onfind, afterState }: {
    item: EntrySummary; sections: Section[]; manual?: boolean; pinScope?: string; direct?: 'pin' | 'restore';
    onedit?: () => void; onfocus?: () => void; onfind?: () => void; afterState?: (state: string) => Promise<void>;
  } = $props();
  let dialog: HTMLDialogElement;
  let mode = $state('menu');
  let error = $state('');
  let busy = $state(false);
  let picked = $state<string[]>([]);
  let destination = $state('');
  let linkQuery = $state('');
  let linkResults = $state<EntrySummary[]>([]);
  let manualNotes = $state<EntrySummary[]>([]);
  let linkedTopics = $state<Section[]>([]);
  let current = $derived(sections.find((section) => section.id === item.section_id));
  let parent = $derived.by(() => {
    let candidate = sections.find((section) => section.id === current?.parent_id);
    for (let depth = 0; candidate?.parent_id && candidate.parent_id !== 'notes' && depth < sections.length; depth++) {
      const ancestor = sections.find((section) => section.id === candidate?.parent_id);
      if (!ancestor) break;
      candidate = ancestor;
    }
    return candidate;
  });
  let original = $derived(JSON.parse(item.pin_scopes ?? '[]') as string[]);
  let levels = $derived([
    { id: '', label: 'Главная страница' },
    ...(parent ? [{ id: parent.id, label: 'Родительский раздел · ' + parent.name }] : []),
    ...(current ? [{ id: current.id, label: (parent ? 'Текущий подраздел · ' : 'Текущий раздел · ') + current.name }] : []),
    ...sections.filter((section) => original.includes(section.id) && section.id !== current?.id && section.id !== parent?.id)
      .map((section) => ({ id: section.id, label: sectionName(section, sections) }))
  ]);
  function open(view: string) {
    mode = view;
    error = '';
    picked = [...original];
    destination = '';
    dialog.showModal();
  }
  async function submit(command: Record<string, unknown>, state?: string) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await change({ id: item.id, ...command });
      dialog.close();
      if (state && afterState) await afterState(state);
      else await invalidateAll();
    } catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
  async function showLinks() {
    mode = 'link';
    error = '';
    linkedTopics = [];
    manualNotes = [];
    linkQuery = '';
    linkResults = [];
    try {
      const response = await fetch('/api/space?links=' + item.id);
      if (!response.ok) throw new Error();
      const links: { topics: Section[]; notes: EntrySummary[] } = await response.json();
      linkedTopics = links.topics;
      manualNotes = links.notes;
    } catch { error = 'Не удалось загрузить связи.'; }
  }
  async function findNotes(event: SubmitEvent) {
    event.preventDefault();
    error = '';
    linkResults = [];
    if (!linkQuery.trim()) return;
    try {
      const response = await fetch('/api/space?q=' + encodeURIComponent(linkQuery));
      if (!response.ok) throw new Error();
      const result: { items: EntrySummary[] } = await response.json();
      linkResults = result.items.filter((note) => note.id !== item.id && !manualNotes.some((linked) => linked.id === note.id));
      if (!linkResults.length) error = 'Заметки не найдены.';
    } catch { error = 'Не удалось выполнить поиск.'; }
  }
  function savePins() {
    const changes = levels.filter(({ id }) => original.includes(id) !== picked.includes(id))
      .map(({ id: scope }) => ({ scope, pinned: picked.includes(scope) }));
    if (changes.length) void submit({ action: 'pinSet', changes });
    else dialog.close();
  }
</script>

{#if direct === 'restore'}
  <button class="quiet strong" onclick={() => open('restore')}>Восстановить</button>
{:else if direct === 'pin' && item.state === 'active'}
  <button class="quiet" type="button" onclick={() => open('pin')}><Icon name="pin" size={17} />{original.length ? 'Закреплено' : 'Закрепить'}</button>
{:else}
  <button class="icon-button context-trigger" type="button" aria-label={'Действия «' + entryTitle(item) + '»'} onclick={() => open('menu')}><Icon name="more" size={20} /></button>
{/if}
<dialog class="context-sheet" bind:this={dialog} aria-label={'Действия с записью «' + entryTitle(item) + '»'}>
  <header><h2>{mode === 'pin' ? 'Где закрепить' : mode === 'move' ? 'Куда переместить' : mode === 'trash' ? 'Удалить запись?' : entryTitle(item)}</h2>
    <button class="quiet" type="button" onclick={() => dialog.close()}>Закрыть</button></header>
  {#if mode === 'pin'}
    <div class="context-options">{#each levels as level (level.id)}
      <label><input type="checkbox" value={level.id} bind:group={picked} />{level.label}</label>
    {/each}</div>
    <button class="quiet strong" type="button" disabled={busy} onclick={savePins}>Сохранить закрепление</button>
  {:else if mode === 'link'}
    <div class="stack-form">
      <label>Тема или подтема
        <select bind:value={destination}>
          <option value="">Выберите раздел</option>
          {#each sections.filter((section) => section.id !== item.section_id && !linkedTopics.some((link) => section.id === link.id)) as section (section.id)}
            <option value={section.id}>{sectionName(section, sections)}</option>
          {/each}
        </select>
      </label>
      <button class="quiet" disabled={busy || !destination}
        onclick={() => submit({ action: 'link', kind: 'topic', target: destination, linked: true })}>Связать с темой</button>
      <form class="search-bar" onsubmit={findNotes}>
        <input type="search" aria-label="Найти заметку" bind:value={linkQuery} maxlength="180" />
        <button class="quiet">Найти</button>
      </form>
      {#each linkResults as note (note.id)}
        <button class="quiet" disabled={busy} onclick={() => submit({ action: 'link', kind: 'note', target: note.id, linked: true })}>Связать с «{entryTitle(note)}»</button>
      {/each}
      {#each linkedTopics as topic (topic.id)}
        <button class="quiet" disabled={busy} onclick={() => submit({ action: 'link', kind: 'topic', target: topic.id, linked: false })}>Убрать связь с «{topic.name}»</button>
      {/each}
      {#each manualNotes as note (note.id)}
        <button class="quiet" disabled={busy} onclick={() => submit({ action: 'link', kind: 'note', target: note.id, linked: false })}>Убрать связь с «{entryTitle(note)}»</button>
      {/each}
    </div>
  {:else if mode === 'move' || mode === 'restore'}
    <label class="stack-form">Раздел назначения
      <select bind:value={destination}>
        <option value="">{mode === 'restore' ? 'Исходный раздел' : 'Выберите раздел'}</option>
        {#each sections as section (section.id)}<option value={section.id}>{sectionName(section, sections)}</option>{/each}
      </select>
    </label>
    <button class="quiet strong" type="button" disabled={busy || (mode === 'move' && !destination)}
      onclick={() => mode === 'move' ? submit({ action: 'move', ids: [item.id], section: destination }) :
      submit({ action: 'state', ids: [item.id], state: 'active', section: destination || undefined }, 'active')}>{mode === 'move' ? 'Переместить' : 'Восстановить'}</button>
  {:else if mode === 'trash'}
    <p>Запись переместится в корзину. Оттуда её можно восстановить.</p>
    <button class="quiet strong" disabled={busy} onclick={() => submit({ action: 'state', ids: [item.id], state: 'trash' }, 'trash')}>В корзину</button>
  {:else if mode === 'erase'}
    <p>Запись и её версии будут удалены без возможности восстановления.</p>
    <button class="quiet strong" disabled={busy} onclick={() => submit({ action: 'erase', confirm: true }, 'trash')}>Подтвердить удаление</button>
  {:else}
    <div class="context-options">
      {#if item.state === 'active'}
        <button onclick={() => mode = 'pin'}>{original.length ? 'Изменить закрепление' : 'Закрепить'}</button>
        <button onclick={() => mode = 'move'}>Переместить</button>
        <button onclick={showLinks}>Связать с темой или заметкой</button>
      {:else}<button onclick={() => mode = 'restore'}>Восстановить</button>{/if}
      {#if item.state !== 'trash'}
        {#if onedit}<button onclick={() => { dialog.close(); onedit?.(); }}>Редактировать</button>
        {:else}<a href={entryPath(item.id) + '?edit=1'}>Редактировать</a>{/if}
      {/if}
      {#if onfind}<button onclick={() => { dialog.close(); onfind?.(); }}>Поиск в записи</button>{/if}
      {#if onfocus}<button onclick={() => { dialog.close(); onfocus?.(); }}>Концентрация</button>{/if}
      {#if manual || pinScope !== undefined}
        <details><summary>Изменить порядок</summary>
          {#each [['up','Выше'],['down','Ниже']] as [direction, label]}
            <button disabled={busy} onclick={() => submit(pinScope === undefined
              ? { action: 'entryOrder', direction } : { action: 'pinOrder', scope: pinScope, direction })}>{label}</button>
          {/each}
        </details>
      {/if}
      {#if item.state === 'active'}<button disabled={busy} onclick={() => submit({ action: 'state', ids: [item.id], state: 'archive' }, 'archive')}>Отправить в архив</button>{/if}
      {#if item.state !== 'trash'}
        <button disabled={busy} onclick={() => mode = 'trash'}>Удалить</button>
      {:else}<button onclick={() => mode = 'erase'}>Удалить навсегда</button>{/if}
    </div>
  {/if}
  {#if error}<p role="alert" class="library-alert">{error}</p>{/if}
</dialog>
