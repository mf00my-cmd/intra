<script lang="ts">
  import BrandHorizon from '../../lib/components/BrandHorizon.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
  import { onMount } from 'svelte';
  import { invalidate } from '$app/navigation';
  let today = $state('');
  onMount(() => {
    const update = () => { today = new Intl.DateTimeFormat('ru-RU', {weekday:'long',day:'numeric',month:'long'}).format(new Date()); };
    update();
    const refresh = () => { if (document.visibilityState === 'visible') void invalidate('intra:home-attention'); };
    const timer = setInterval(() => { update(); refresh(); }, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  });
</script>

<svelte:head><title>INTRA · Главная</title></svelte:head>
<div class="home-identity">
  <div class="brand-lockup"><h1 class="brand">INTRA</h1><BrandHorizon /></div>
  <p class="home-date">{today}</p>
</div>
<nav class="section-grid home-grid" aria-label="Разделы">
  {#each data.roots as section (section.id)}
    <a class="section-card home-tile" class:vector-attention={section.id === "vector" && data.vectorAttention} href={section.href}>
      <Icon name={section.icon} size={section.id === "vector" ? 44 : 32} />
      <h2>{section.name}</h2>
      {#if section.id === "vector" && data.vectorAttention}<small class="attention-label">Требует внимания</small>{/if}
    </a>
  {/each}
</nav>

<style>
.home-identity {margin:clamp(32px,9svh,80px) 0 clamp(32px,7svh,64px);}
.home-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;width:min(100%,400px);}
.section-card.home-tile {aspect-ratio:1.12;min-height:132px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;box-sizing:border-box;background:#090909;border:1px solid #252525;border-radius:20px;color:#f5f5f5;}
.section-card.home-tile h2 {font-size:1rem;font-weight:600;line-height:1.25;margin:0;}
.home-tile[href="/vector"] {color:#BAA578;}
.home-tile[href="/vector"] :global(svg) {transform:none;}
.section-card.home-tile.vector-attention {border-color:#BAA578;box-shadow:0 0 22px #baa57826;position:relative;}
.attention-label {font-size:.7rem;color:#E7DCC6;text-align:center;line-height:1.2;}
.vector-attention {gap:8px;}
</style>
