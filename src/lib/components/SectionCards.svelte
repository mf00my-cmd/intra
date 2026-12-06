<script lang="ts">
  import type { Section } from '../library/model';
  import { sectionPath } from '../library/model';
  import SectionMenu from './SectionMenu.svelte';
  import Icon from './Icon.svelte';

  const plurals = new Intl.PluralRules('ru');
  const units: Record<string, string> = { one: 'запись', few: 'записи', many: 'записей', other: 'записи' };
  const entryCount = (value: number) => value + ' ' + units[plurals.select(value)];
  let { items, counts, sections }: { items: Section[]; counts: Record<string, number>; sections: Section[] } = $props();
</script>

<div class="section-grid subsection-grid">
  {#each [...items].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) as item (item.id)}
    <div class="subsection-tile">
      <a href={sectionPath(item)}>
        <Icon name={item.icon} size={22} />
        <span><strong>{item.name}{#if item.pinned}<Icon name="pin" size={14} />{/if}</strong><small>{entryCount(counts[item.id] ?? 0)}</small></span>
      </a>
      <SectionMenu {item} {sections} />
    </div>
  {/each}
</div>
