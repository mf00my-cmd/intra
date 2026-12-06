<script lang="ts">
  import { afterNavigate } from '$app/navigation';
  import { onMount } from 'svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import { defaults, preferences, savePreferences } from '../../lib/preferences';
  import type { LayoutProps } from './$types';
  let { children, data }: LayoutProps = $props();
  let settings = $state(false);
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
      if (Date.now() >= lockAt) window.location.replace('/login');
    };
    const timer = window.setTimeout(lockIfIdle, remaining);
    document.addEventListener('visibilitychange', lockIfIdle);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', lockIfIdle);
    };
  });
</script>

<div class="shell">
  <header class="top">
    <a class="brand" href="/" aria-label="INTRA — главная">INTRA</a>
    <div class="top-actions">
      <button class="icon-button" type="button" disabled title="Радио появится на этапе 05" aria-label="Радио — в разработке"><Icon name="radio" /></button>
      <button class="icon-button" type="button" disabled title="Поиск появится на следующих этапах" aria-label="Поиск — в разработке"><Icon name="search" /></button>
      <button class="icon-button menu-button" type="button" aria-label="Меню" aria-expanded={settings}
        onclick={() => settings = !settings}><Icon name="menu" /></button>
    </div>
    {#if settings}
      <div class="menu-panel">
        <label><input type="checkbox" bind:checked={options.intro} onchange={() => savePreferences(options)} /> Заставка</label>
        <label><input type="checkbox" bind:checked={options.sound} onchange={() => savePreferences(options)} /> Звук заставки</label>
        <form method="POST" action="/logout"><button type="submit"><Icon name="lock" size={17} /> Заблокировать</button></form>
      </div>
    {/if}
  </header>

  <main class="workspace">{@render children()}</main>

  <footer class="dock" aria-label="Быстрые действия">
    <button type="button" class="assistant" disabled title="Помощник появится на этапе 04"><Icon name="sparkle" size={19} /> Помощник</button>
    <button type="button" class="create" disabled aria-label="Создание содержимого — в разработке" title="Создание появится на этапе 02"><Icon name="plus" size={22} /></button>
  </footer>
</div>
