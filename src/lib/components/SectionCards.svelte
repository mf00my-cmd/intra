<script lang="ts">
  import { goto } from '$app/navigation';
  import type { Section } from '../library/model';
  import { sectionPath } from '../library/model';
  import SectionMenu from './SectionMenu.svelte';
  import Icon from './Icon.svelte';

  function resume(event: MouseEvent, item: Section) {
    if (item.parent_id !== 'notes' || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    try {
      const last = localStorage.getItem('intra-topic-last:' + item.id);
      const byId = new Map(sections.map((section) => [section.id, section]));
      let current = last ? byId.get(last) : undefined;
      for (let depth = 0; current && depth < sections.length; depth++) {
        if (current.id === item.id && last && last !== item.id) {
          event.preventDefault();
          void goto('/' + last);
          return;
        }
        current = current.parent_id ? byId.get(current.parent_id) : undefined;
      }
    } catch { /* The link works without local preferences. */ }
  }

  const plurals = new Intl.PluralRules('ru');
  const units: Record<string, string> = { one: 'запись', few: 'записи', many: 'записей', other: 'записи' };
  const entryCount = (value: number) => value + ' ' + units[plurals.select(value)];
  let { items, counts, sections }: { items: Section[]; counts: Record<string, number>; sections: Section[] } = $props();
</script>

<div class="section-grid subsection-grid">
  {#each [...items].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) as item (item.id)}
    <div class="subsection-tile">
      <a href={sectionPath(item)} onclick={(event) => resume(event, item)}>
        <Icon name={item.icon} size={22} />
        <span><strong>{item.name}{#if item.pinned}<Icon name="pin" size={14} />{/if}</strong><small>{entryCount(counts[item.id] ?? 0)}</small></span>
      </a>
      <SectionMenu {item} {sections} />
    </div>
  {/each}
</div>
