<script lang="ts">
  import type { Section } from '../library/model';
  import { sectionPath } from '../library/model';
  import Icon from './Icon.svelte';
  import NewSubsection from './NewSubsection.svelte';
  import SectionMenu from './SectionMenu.svelte';

  let { root, current, path, sections }: { root: Section; current: Section; path: Section[]; sections: Section[] } = $props();
  let dialog: HTMLDialogElement;
  let expanded = $state<Record<string, boolean>>({});
  const children = (id: string) => sections.filter(({ parent_id }) => parent_id === id);
  const reveals = (id: string) => expanded[id] ?? path.some((item) => item.id === id);
</script>

<button class="icon-button" aria-label="Дерево подтем" onclick={() => dialog.showModal()}><Icon name="menu" /></button>
<dialog class="topic-drawer" bind:this={dialog} aria-label="Дерево подтем" onclick={(event) => {
  if (event.target === dialog) dialog.close();
}}>
  <nav aria-label="Подтемы">
    <div class="library-heading">
      <a href="/notes">Все темы</a>
      <button class="quiet" onclick={() => dialog.close()}>Закрыть</button>
    </div>
    <a class="topic-root" href={sectionPath(root)} aria-current={current.id === root.id ? 'page' : undefined}
      onclick={() => dialog.close()}>{root.name}</a>
    {@render branch(root.id)}
    <NewSubsection parent={current.id} />
  </nav>
</dialog>

{#snippet branch(parent: string)}
  {#if children(parent).length}
    <ul class="topic-branches">
      {#each children(parent) as item (item.id)}
        <li>
          <div class="topic-row">
            {#if children(item.id).length}
              <button class="icon-button" aria-label={(reveals(item.id) ? 'Свернуть ' : 'Развернуть ') + item.name}
                aria-expanded={reveals(item.id)} onclick={() => expanded[item.id] = !reveals(item.id)}><Icon name="chevron" size={15} /></button>
            {/if}
            <a href={sectionPath(item)} aria-current={current.id === item.id ? 'page' : undefined}
              onclick={() => dialog.close()}>{item.name}</a>
            <SectionMenu {item} {sections} />
          </div>
          {#if reveals(item.id)}{@render branch(item.id)}{/if}
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}
