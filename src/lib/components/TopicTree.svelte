<script lang="ts">
  import { goto } from '$app/navigation';
  import { onMount } from 'svelte';
  import type { Section } from '../library/model';
  import { sectionPath } from '../library/model';
  import Icon from './Icon.svelte';
  import NewSubsection from './NewSubsection.svelte';
  import SectionMenu from './SectionMenu.svelte';

  let { current, path = [], sections, drawer = false }: {
    current?: Section; path?: Section[]; sections: Section[]; drawer?: boolean
  } = $props();
  const key = 'intra-topic-branches';
  let dialog = $state<HTMLDialogElement>();
  let expanded = $state<Record<string, boolean>>({});
  let filterDialog = $state<HTMLDialogElement>();
  let query = $state('');
  let pinnedOnly = $state(false);
  let term = $derived(query.trim().toLocaleLowerCase('ru'));
  let filtering = $derived(Boolean(term || pinnedOnly));
  let branches = $derived.by(() => {
    const groups = new Map<string, Section[]>();
    for (const section of sections) {
      if (!section.parent_id) continue;
      const group = groups.get(section.parent_id) ?? [];
      group.push(section);
      groups.set(section.parent_id, group);
    }
    for (const group of groups.values()) group.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
    return groups;
  });
  let sectionsById = $derived(new Map(sections.map((section) => [section.id, section])));
  function included(parent: string) {
    const ids = JSON.parse(sectionsById.get(parent)?.included_ids ?? '[]') as string[];
    return ids.map((id) => sectionsById.get(id))
      .filter((item): item is Section => Boolean(item && item.parent_id !== parent));
  }
  const children = (id: string) => branches.get(id) ?? [];
  const visible = (item: Section): boolean => !filtering ||
    ((!pinnedOnly || Boolean(item.pinned)) && item.name.toLocaleLowerCase('ru').includes(term)) ||
    children(item.id).some(visible) || included(item.id).some((link) =>
      (!pinnedOnly || Boolean(link.pinned)) && link.name.toLocaleLowerCase('ru').includes(term));
  const reveals = (id: string) => filtering || (expanded[id] ?? (id === current?.id || path.some((item) => item.id === id)));

  function readExpanded() {
    try { expanded = JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; } catch { expanded = {}; }
  }
  onMount(readExpanded);

  function remember(values: Record<string, boolean>) {
    expanded = values;
    try { localStorage.setItem(key, JSON.stringify(values)); } catch { /* The tree works without storage. */ }
  }

  let allExpanded = $derived(sections.filter(({ id }) => id !== 'notes' && isTopic(id)).every(({ id }) => reveals(id)));
  let hasTopics = $derived(children('notes').length > 0);
  function isTopic(id: string) {
    let candidate = sections.find((section) => section.id === id);
    for (let depth = 0; candidate?.parent_id && depth < sections.length; depth++) {
      if (candidate.parent_id === 'notes') return true;
      candidate = sections.find(({ id }) => id === candidate?.parent_id);
    }
    return false;
  }
  function toggleAll() {
    remember(Object.fromEntries(sections.map(({ id }) => [id, !allExpanded])));
  }

  function visit(event: MouseEvent, item: Section) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (drawer) { dialog?.close(); return; }
    if (item.parent_id !== 'notes') return;
    try {
      const last = localStorage.getItem('intra-topic-last:' + item.id);
      if (!last || last === item.id) return;
      const byId = new Map(sections.map((section) => [section.id, section]));
      let target = byId.get(last);
      for (let depth = 0; target && depth < sections.length; depth++) {
        if (target.id === item.id) {
          event.preventDefault();
          void goto('/' + last);
          return;
        }
        target = target.parent_id ? byId.get(target.parent_id) : undefined;
      }
    } catch { /* The link works without storage. */ }
  }
</script>

{#if drawer}
  <button class="icon-button" aria-label="Дерево подтем" aria-haspopup="dialog"
    onclick={() => { readExpanded(); dialog?.showModal(); }}><Icon name="panel-left" /></button>
  <dialog class="topic-drawer" bind:this={dialog} aria-label="Дерево подтем"
    onclick={(event) => { if (event.target === dialog) dialog?.close(); }}>
    <nav class="topic-index" aria-label="Темы и подтемы">
      <div class="tree-drawer-heading">
        <a class="quiet" href="/notes" onclick={() => dialog?.close()}>Все темы</a>
        <button class="icon-button" aria-label="Закрыть дерево" onclick={() => dialog?.close()}><Icon name="close" /></button>
      </div>
      {@render tree()}
    </nav>
  </dialog>
{:else}
  <nav class="topic-index" aria-label="Каталог тем">{@render tree()}</nav>
{/if}

<dialog class="context-popup" bind:this={filterDialog} aria-label="Фильтр тем">
    <div class="stack-form">
      <label>Название темы<input type="search" bind:value={query} /></label>
      <div class="library-utilities popup-buttons">
        {#if query}<button class="quiet" onclick={() => query = ''}>Сбросить</button>{/if}
        <button class="quiet" onclick={() => filterDialog?.close()}>Готово</button>
      </div>
    </div>
  </dialog>

{#snippet tree()}
  <div class="tree-controls">
    <NewSubsection parent="notes" tree />
    <div class="tree-tools">
      <button class="icon-button tree-control" aria-label="Только закреплённые темы" aria-pressed={pinnedOnly}
        title="Только закреплённые темы" onclick={() => pinnedOnly = !pinnedOnly}><Icon name="pin" size={18} /></button>
      <button class="icon-button tree-control" class:reversed={allExpanded} aria-label={allExpanded ? 'Свернуть всё' : 'Развернуть всё'}
        title={allExpanded ? 'Свернуть всё' : 'Развернуть всё'} disabled={filtering || !hasTopics}
        onclick={toggleAll}><Icon name="double" size={18} /></button>
      <button type="button" class="icon-button tree-control" aria-haspopup="dialog" aria-label="Фильтр тем" title="Фильтр тем"
        class:filter-active={Boolean(term)} onclick={() => filterDialog?.showModal()}><Icon name="sort" size={18} /></button>
    </div>
  </div>
  {@render branch('notes', 0)}
{/snippet}

{#snippet branch(parent: string, depth: number)}
  <ul class="topic-branches" class:tree-indented={depth > 0 && depth <= 7}>
    {#each children(parent).filter(visible) as item (item.id)}
      <li>
        <div class="topic-row">
          <button class="icon-button tree-toggle" aria-label={(reveals(item.id) ? 'Свернуть ' : 'Развернуть ') + item.name}
            aria-expanded={reveals(item.id)} disabled={filtering}
            onclick={() => remember({ ...expanded, [item.id]: !reveals(item.id) })}><Icon name="chevron" size={15} /></button>
          <a href={sectionPath(item)} aria-current={current?.id === item.id ? 'page' : undefined}
            onclick={(event) => visit(event, item)}>
            <Icon name={item.icon} size={17} /><span>{item.name}</span>
            {#if item.pinned}<Icon name="pin" size={13} />{/if}
          </a>
          <SectionMenu {item} {sections} />
        </div>
        {#if reveals(item.id)}{@render branch(item.id, depth + 1)}{/if}
      </li>
    {/each}
    {#each included(parent).filter((link) => (!pinnedOnly || Boolean(link.pinned)) && link.name.toLocaleLowerCase('ru').includes(term)) as link (link.id)}
      <li class="topic-row topic-included">
        <a href={sectionPath(link)} onclick={() => dialog?.close()} aria-label={link.name + ', включённая тема'}>
          <Icon name="link" size={16} /><span>{link.name}</span>
        </a>
      </li>
    {/each}
    {#if parent !== 'notes' && !filtering}
      <li class="tree-add"><NewSubsection {parent} tree /></li>
    {/if}
  </ul>
{/snippet}
