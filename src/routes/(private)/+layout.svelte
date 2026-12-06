<script lang="ts">
  import { page } from '$app/state';
  import { clearDrafts } from '../../lib/library/drafts';
  import NewEntry from '../../lib/components/NewEntry.svelte';
  import { afterNavigate } from '$app/navigation';
  import { onMount } from 'svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import { defaults, preferences, savePreferences } from '../../lib/preferences';
  import type { LayoutProps } from './$types';
  let { children, data }: LayoutProps = $props();
  let settings = $state(false);
  let locking = $state(false);
  function lock() { locking = true; clearDrafts(); }
  let options = $state({ ...defaults });
  afterNavigate(() => { settings = false; });
  onMount(() => {
    options = preferences();
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('pageshow', restore);
    };
  });
  $effect(() => {
    const remaining = data.deadline - data.serverTime;
    const lockAt = Date.now() + remaining;
    const lockIfIdle = () => {
      if (Date.now() >= lockAt) { lock(); window.location.replace('/login'); }
    };
    const timer = window.setTimeout(lockIfIdle, remaining);
    document.addEventListener('visibilitychange', lockIfIdle);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', lockIfIdle);
    };
  });
</script>

{#if !locking}
<div class="shell">
  <header class="top">
    <a class="brand" href="/" aria-label="INTRA — главная">INTRA</a>
    <div class="top-actions">
      <button class="icon-button" type="button" disabled title="Радио появится на этапе 05" aria-label="Радио — в разработке"><Icon name="radio" /></button>
      <a class="icon-button" href="/search" aria-label="Поиск"><Icon name="search" /></a>
      <button class="icon-button menu-button" type="button" aria-label="Меню" aria-expanded={settings}
        onclick={() => settings = !settings}><Icon name="menu" /></button>
    </div>
    {#if settings}
      <div class="menu-panel">
        <label><input type="checkbox" bind:checked={options.intro} onchange={() => savePreferences(options)} /> Заставка</label>
        <label><input type="checkbox" bind:checked={options.sound} onchange={() => savePreferences(options)} /> Звук заставки</label>
        <a class="menu-link" href="/library"><Icon name="other" size={17} /> Управление разделами</a>
        <form method="POST" action="/logout" onsubmit={clearDrafts}><button type="submit"><Icon name="lock" size={17} /> Заблокировать</button></form>
      </div>
    {/if}
  </header>

  <main class="workspace">{@render children()}</main>

  <footer class="dock" aria-label="Быстрые действия">
    <button type="button" class="assistant" disabled title="Помощник появится на этапе 04"><Icon name="sparkle" size={19} /> Помощник</button>
    <NewEntry section={page.data.section?.id} icon />
  </footer>
</div>
{/if}
