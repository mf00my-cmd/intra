<script lang="ts">
  import BrandHorizon from '../../lib/components/BrandHorizon.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
  import { onMount } from 'svelte';
  let today = $state('');
  onMount(() => {
    const update = () => { today = new Intl.DateTimeFormat('ru-RU', {weekday:'long',day:'numeric',month:'long'}).format(new Date()); };
    update(); const timer = setInterval(update, 60000); return () => clearInterval(timer);
  });
</script>

<svelte:head><title>INTRA · Главная</title></svelte:head>
<div class="home-identity">
  <div class="brand-lockup"><h1 class="brand">INTRA</h1><BrandHorizon /></div>
  <p class="home-date">{today}</p>
</div>
<nav class="section-grid home-grid" aria-label="Разделы">
  {#each data.roots as section (section.id)}
    <a class="section-card home-tile" href={section.href}>
      <Icon name={section.icon} size={29} />
      <h2>{section.name}</h2>
    </a>
  {/each}
</nav>
