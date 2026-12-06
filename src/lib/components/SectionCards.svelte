<script lang="ts">
  import type { Section } from '../library/model';
  import { descriptions, sectionPath } from '../library/model';
  import Icon from './Icon.svelte';
  let { items, home = false }: { items: Section[]; home?: boolean } = $props();
</script>

<div class="section-grid">
  {#each items as item (item.id)}
    <a class={home ? 'section-card' : 'section-card compact-card'} href={sectionPath(item)}>
      <div class="card-top">
        <span class="card-icon"><Icon name={item.icon} size={24} /></span>
        <span class="card-arrow"><Icon name="arrow" size={18} /></span>
      </div>
      <div class="card-copy">
        <h2>{item.name}</h2>
        {#if home && descriptions[item.id]}<p>{descriptions[item.id]}</p>{/if}
      </div>
    </a>
  {/each}
</div>
