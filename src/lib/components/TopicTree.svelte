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
  const modes = [
    ['created', 'По дате'],
    ['activity', 'По последней активности'],
    ['notes', 'По количеству записей'],
    ['name', 'По названию']
  ] as const;
  type SortMode = typeof modes[number][0];
  const sortKey = 'intra-topic-sort';
  const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
  const plural = new Intl.PluralRules('ru');
  const labelCount = (value: number, labels: [string,string,string]) =>
    value + ' ' + labels[plural.select(value) === 'one' ? 0 : plural.select(value) === 'few' ? 1 : 2];
  let sortDialog = $state<HTMLDialogElement>();
  let sortTrigger = $state<HTMLButtonElement>();
  let sortOpen = $state(false);
  function positionSort() {
    if (!sortDialog?.open || !sortTrigger) return;
    const rect = sortTrigger.getBoundingClientRect();
    const width = Math.min(248, window.innerWidth - 24);
    const right = Math.min(window.innerWidth - 12, Math.max(width + 12, rect.right + 2));
    sortDialog.style.width = width + 'px';
    sortDialog.style.left = (right - width) + 'px';
    sortDialog.style.setProperty('--choice-pointer', Math.max(12, Math.min(width - 12, rect.left + rect.width / 2 - (right - width))) + 'px');
    const h = sortDialog.getBoundingClientRect().height;
    const below = rect.bottom + 10;
    const above = rect.top - h - 10;
    const flip = below + h > window.innerHeight - 12 && above >= 12;
    sortDialog.classList.toggle('above', flip);
    sortDialog.style.top = Math.max(12, Math.min(flip ? above : below, window.innerHeight - h - 12)) + 'px';
  }
  function openSort() {
    if (!sortDialog) return;
    if (sortDialog.open) { sortDialog.close(); return; }
    sortDialog.showModal();
    sortOpen = true;
    positionSort();
    sortDialog.focus({ preventScroll: true });
  }
  function closeSort() {
    sortOpen = false;
    sortTrigger?.focus({ preventScroll: true });
  }
  let sortMode = $state<SortMode>('created');
  let pinnedOnly = $state(false);
  // Only one insertion target per expanded root branch. Expanding a descendant
  // moves that branch's insertion control to the deepest selected open branch.
  let creationTargets = $state<Record<string,string>>({});
  let branches = $derived.by(() => {
    const groups = new Map<string, Section[]>();
    for (const section of sections) {
      if (!section.parent_id || section.visibility === 'hidden' || section.visibility === 'trash') continue;
      const group = groups.get(section.parent_id) ?? [];
      group.push(section);
      groups.set(section.parent_id, group);
    }
    return groups;
  });
  let sectionsById = $derived(new Map(sections.map((section) => [section.id, section])));
  function included(parent: string) {
    const ids = JSON.parse(sectionsById.get(parent)?.included_ids ?? '[]') as string[];
    return ids.map((id) => sectionsById.get(id))
      .filter((item): item is Section => Boolean(item && (item.parent_id !== parent || item.visibility !== 'visible')));
  }
  const children = (id: string) => branches.get(id) ?? [];
  const visible = (item: Section): boolean => !pinnedOnly || Boolean(item.pinned) ||
    children(item.id).some(visible) || included(item.id).some((link) => Boolean(link.pinned));
  const reveals = (id: string) => pinnedOnly || (expanded[id] ?? (id === current?.id || path.some((item) => item.id === id)));

  function sortedBranch(parent: string) {
    const rows = [
      ...children(parent).filter(visible).map((item) => ({ item, alias: false })),
      ...included(parent).filter((item) => !pinnedOnly || item.pinned).map((item) => ({ item, alias: true }))
    ];
    return rows.sort((a, b) => {
      const pin = Number(Boolean(b.item.pinned)) - Number(Boolean(a.item.pinned));
      if (pin) return pin;
      if (sortMode === 'name') return collator.compare(a.item.name, b.item.name);
      const field = sortMode === 'created' ? 'created_at' : sortMode === 'activity' ? 'activity_at' :
        'note_count';
      const first = a.item[field];
      const second = b.item[field];
      if (first == null || second == null) return Number(first == null) - Number(second == null);
      return second - first || collator.compare(a.item.name, b.item.name);
    });
  }

  function readSort() {
    try {
      const saved = JSON.parse(localStorage.getItem(sortKey) ?? '{}');
      sortMode = modes.some(([mode]) => mode === saved.mode) ? saved.mode : 'created';
    } catch { /* Optional local preference. */ }
  }

  function rememberSort(mode: SortMode) {
    sortMode = mode;
    try { localStorage.setItem(sortKey, JSON.stringify({ mode })); }
    catch { /* Sorting remains available without storage. */ }
  }

  function readExpanded() {
    try { expanded = JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; } catch { expanded = {}; }
  }
  onMount(() => {
    readExpanded();
    readSort();
    window.addEventListener('intra-topic-sort-changed', readSort);
    window.addEventListener('resize', positionSort);
    window.addEventListener('scroll', positionSort, true);
    return () => {
      window.removeEventListener('intra-topic-sort-changed', readSort);
      window.removeEventListener('resize', positionSort);
      window.removeEventListener('scroll', positionSort, true);
    };
  });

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
  function rootOf(id: string): string {
    let item=sectionsById.get(id);
    for(let depth=0;item?.parent_id && depth<sections.length;depth++){
      if(item.parent_id==='notes')return item.id;
      item=sectionsById.get(item.parent_id);
    }
    return id;
  }
  function visibleTarget(root:string):string {
    const preferred=creationTargets[root] ?? (current && rootOf(current.id)===root ? current.id : root);
    let item=sectionsById.get(preferred);
    if(!item || rootOf(item.id)!==root)return root;
    const chain:string[]=[];
    for(let depth=0;item && depth<sections.length;depth++){
      chain.unshift(item.id);
      if(item.id===root)break;
      item=item.parent_id?sectionsById.get(item.parent_id):undefined;
    }
    let target=root;
    for(const id of chain){if(!reveals(id))break;target=id;}
    return target;
  }
  function toggleBranch(id:string){
    const open=!reveals(id);
    if(open)creationTargets={...creationTargets,[rootOf(id)]:id};
    else if(visibleTarget(rootOf(id))===id || creationTargets[rootOf(id)]===id){
      const parent=sectionsById.get(id)?.parent_id;
      creationTargets={...creationTargets,[rootOf(id)]:parent && parent!=='notes'?parent:id};
    }
    remember({...expanded,[id]:open});
  }
  function toggleAll() {
    creationTargets={};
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
    onclick={() => { readExpanded(); readSort(); dialog?.showModal(); }}><Icon name="panel-left" /></button>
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

<dialog class="intra-choice-popover" bind:this={sortDialog} aria-label="Сортировка тем"
  tabindex="-1" onclose={closeSort}
  onclick={(event) => { if (event.target === sortDialog) sortDialog?.close(); }}>
  <div class="intra-choice-list" aria-label="Режим сортировки">
    {#each modes as [mode, label] (mode)}
      <button type="button" aria-pressed={sortMode === mode} onclick={() => { rememberSort(mode); sortDialog?.close(); }}>
        <span>{label}</span>{#if sortMode === mode}<span class="intra-choice-indicator" aria-hidden="true"><Icon name="check" size={16} /></span>{/if}
      </button>
    {/each}
  </div>
</dialog>

{#snippet tree()}
  <div class="tree-controls">
    <NewSubsection parent="notes" tree />
    <div class="tree-tools">
      <button class="icon-button tree-control" aria-label="Только закреплённые темы" aria-pressed={pinnedOnly}
        title="Только закреплённые темы" onclick={() => pinnedOnly = !pinnedOnly}><Icon name="pin" size={18} /></button>
      <button class="icon-button tree-control" class:reversed={allExpanded} aria-label={allExpanded ? 'Свернуть всё' : 'Развернуть всё'}
        title={allExpanded ? 'Свернуть всё' : 'Развернуть всё'} disabled={pinnedOnly || !hasTopics}
        onclick={toggleAll}><Icon name="double" size={18} /></button>
      <button type="button" class="icon-button tree-control intra-choice-trigger" aria-haspopup="dialog" aria-label="Сортировка тем" title="Сортировка тем"
        bind:this={sortTrigger} aria-expanded={sortOpen} onclick={openSort}><Icon name="sort" size={18} /></button>
    </div>
  </div>
  {@render branch('notes', 0)}
{/snippet}

{#snippet branch(parent: string, depth: number)}
  <ul class="topic-branches" class:tree-indented={depth > 0 && depth <= 7}>
    {#each sortedBranch(parent) as { item, alias } (item.id)}
      {#if alias}
        <li class="topic-row topic-included" class:primary-topic={depth === 0} class:topic-highlighted={Boolean(item.highlighted)}>
          <a href={sectionPath(item)} onclick={() => dialog?.close()} aria-label={item.name + ', включённая тема'}>
            <Icon name="link" size={depth === 0 ? 21 : 16} />{@render topicLabel(item)}
            {#if item.pinned}<Icon name="pin" size={13} />{/if}
          </a>
        </li>
      {:else}
      <li>
        <div class="topic-row" class:primary-topic={depth === 0} class:topic-highlighted={Boolean(item.highlighted)}>
          <button class="icon-button tree-toggle" aria-label={(reveals(item.id) ? 'Свернуть ' : 'Развернуть ') + item.name}
            aria-expanded={reveals(item.id)} disabled={pinnedOnly}
            onclick={() => toggleBranch(item.id)}><Icon name="chevron" size={15} /></button>
          <a href={sectionPath(item)} aria-label={item.name} aria-current={current?.id === item.id ? 'page' : undefined}
            onclick={(event) => visit(event, item)}>
            <Icon name={item.icon} size={depth === 0 ? 23 : 17} />{@render topicLabel(item)}
            {#if item.pinned}<Icon name="pin" size={13} />{/if}
          </a>
          <SectionMenu {item} {sections} />
        </div>
        {#if reveals(item.id)}{@render branch(item.id, depth + 1)}{/if}
      </li>
      {/if}
    {/each}
    {#if parent !== 'notes' && !pinnedOnly && visibleTarget(rootOf(parent)) === parent}
      <li class="tree-add" data-parent={parent}><NewSubsection {parent} tree /></li>
    {/if}
  </ul>
{/snippet}

{#snippet topicLabel(item: Section)}
  <span class="topic-text"><span class="topic-name">{item.name}</span>
    <small aria-label={'Подтем: ' + (item.topic_count ?? 0) + ', записей: ' + (item.note_count ?? 0)}>
      {labelCount(item.topic_count ?? 0, ['подтема','подтемы','подтем'])} · {labelCount(item.note_count ?? 0, ['запись','записи','записей'])}
    </small>
  </span>
{/snippet}
