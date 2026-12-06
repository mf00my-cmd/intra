<script lang="ts">
  import type { Section } from '../library/model';
  import { descriptions, sectionPath } from '../library/model';
  import SectionMenu from './SectionMenu.svelte';
  import Icon from './Icon.svelte';
  const plurals = new Intl.PluralRules('ru');
  const units: Record<string, string> = { one: 'запись', few: 'записи', many: 'записей', other: 'записи' };
  const entryCount = (value: number) => value + ' ' + units[plurals.select(value)];
  let { items, home = false, counts = {}, sections = [] }: { items: Section[]; home?: boolean; counts?: Record<string, number>; sections?: Section[] } = $props();
</script>

<div class="section-grid">
  {#each items as item (item.id)}
    <div class="section-tile" class:subsection={!home}>
    <a class={home ? 'section-card' : 'section-card compact-card'} href={sectionPath(item)}>
      <div class="card-top">
        <span class="card-icon"><Icon name={item.icon} size={24} /></span>
        {#if home}<span class="card-arrow"><Icon name="arrow" size={18} /></span>{/if}
      </div>
      <div class="card-copy">
        <h2>{item.name}</h2>
        {#if home && descriptions[item.id]}<p>{descriptions[item.id]}</p>
        {:else if !home}<p>{entryCount(counts[item.id] ?? 0)}</p>{/if}
      </div>
    </a>
    {#if !home}<div class="tile-menu"><SectionMenu {item} {sections} /></div>{/if}
    </div>
  {/each}
</div>
