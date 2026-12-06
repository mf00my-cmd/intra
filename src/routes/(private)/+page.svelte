<script lang="ts">
  import BrandHorizon from '../../lib/components/BrandHorizon.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>

<svelte:head><title>INTRA · Главная</title></svelte:head>
<div class="home-identity">
  <div class="brand-lockup"><h1 class="brand">INTRA</h1><BrandHorizon /></div>
</div>
<nav class="section-grid home-grid" aria-label="Разделы">
  {#each data.roots as section (section.id)}
    <a class="section-card home-tile" href={section.href}>
      <Icon name={section.icon} size={29} />
      <h2>{section.name}</h2>
    </a>
  {/each}
</nav>
