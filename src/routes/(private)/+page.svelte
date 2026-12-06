<script lang="ts">
  import Icon from '../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>

<svelte:head><title>INTRA · Главная</title></svelte:head>
<div class="home-identity">
  <h1 class="brand">INTRA</h1>
  <svg class="home-arc" viewBox="0 0 124 17" width="124" height="17" aria-hidden="true">
    <path d="M4 3 Q62 23 120 3" fill="none" stroke="white" stroke-width="1" stroke-linecap="round" />
  </svg>
</div>
<nav class="section-grid home-grid" aria-label="Разделы">
  {#each data.roots as section (section.id)}
    <a class="section-card home-tile" href={section.href}>
      <Icon name={section.icon} size={29} />
      <h2>{section.name}</h2>
    </a>
  {/each}
</nav>

<div class="home-pins">
  <a class="icon-button" href="/pinned" aria-label="Закреплённое"><Icon name="pin" /></a>
</div>
