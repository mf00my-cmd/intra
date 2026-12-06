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
  const children = (id: string) => branches.get(id) ?? [];
  const visible = (item: Section): boolean => !filtering ||
    ((!pinnedOnly || Boolean(item.pinned)) && item.name.toLocaleLowerCase('ru').includes(term)) ||
    children(item.id).some(visible);
  const reveals = (id: string) => filtering || (expanded[id] ?? (id === current?.id || path.some((item) => item.id === id)));

  function readExpanded() {
    try { expanded = JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; } catch { expanded = {}; }
  }
  onMount(readExpanded);

  function remember(values: Record<string, boolean>) {
    expanded = values;
    try { localStorage.setItem(key, JSON.stringify(values)); } catch { /* The tree works without storage. */ }
  }

  function expandAll(open: boolean) {
    remember(Object.fromEntries(sections.map(({ id }) => [id, open])));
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

{#snippet tree()}
  <div class="tree-controls">
    <NewSubsection parent="notes" tree />
    <details class="tree-tools">
      <summary class="icon-button" aria-label="Фильтры и вид дерева" title="Фильтры и вид дерева"><Icon name="sort" size={18} /></summary>
      <div class="row-popover">
        <input type="search" aria-label="Фильтр тем" placeholder="Название темы" bind:value={query} />
        <label><input type="checkbox" bind:checked={pinnedOnly} /> Только закреплённые темы</label>
        <button class="quiet" disabled={filtering} onclick={() => expandAll(true)}>Развернуть всё</button>
        <button class="quiet" disabled={filtering} onclick={() => expandAll(false)}>Свернуть всё</button>
      </div>
    </details>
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
    {#if parent !== 'notes' && !filtering}
      <li class="tree-add"><NewSubsection {parent} tree /></li>
    {/if}
  </ul>
{/snippet}
