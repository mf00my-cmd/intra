<script lang="ts">
  import { page } from '$app/state';
  import { clearDrafts } from '../../lib/library/drafts';
  import { afterNavigate } from '$app/navigation';
  import { onMount } from 'svelte';
  import BrandHorizon from '../../lib/components/BrandHorizon.svelte';
  import TopicTree from '../../lib/components/TopicTree.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import { defaults, preferences, savePreferences } from '../../lib/preferences';
  import type { LayoutProps } from './$types';
  let { children, data }: LayoutProps = $props();
  let home = $derived(page.url.pathname === '/');
  let topicNavigation = $derived(page.data.topicNavigation);
  let menu = $state<HTMLDialogElement>();
  let locking = $state(false);
  function lock() { locking = true; clearDrafts(); }
  let options = $state({ ...defaults });
  afterNavigate(() => { menu?.close(); });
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
<div class="shell" class:home-shell={home}>
  <header class="top">
    {#if home}
      <button class="icon-button" disabled aria-label="Радио — в разработке"><Icon name="radio" /></button>
    {:else}
      <div class="top-leading">
        {#if topicNavigation}
          <TopicTree drawer current={topicNavigation.current} path={topicNavigation.path} sections={topicNavigation.sections} />
        {/if}
      </div>
      <a class="internal-brand brand-lockup" href="/" aria-label="INTRA — главная"><span class="brand">INTRA</span><BrandHorizon compact /></a>
    {/if}
    <div class="top-actions">
        <a class="icon-button" href={page.data.topic ? '/search?section=' + page.data.topic.id : '/search'}
          aria-label={page.data.topic ? 'Поиск в теме' : 'Поиск'}><Icon name="search" /></a>
      <button class="icon-button menu-button" type="button" aria-label="Меню" aria-haspopup="dialog"
        onclick={() => menu?.showModal()}><Icon name="menu" /></button>
    </div>
    <dialog class="main-drawer" bind:this={menu} aria-label="Меню INTRA" onclick={(event) => {
      if (event.target === menu) menu?.close();
    }}>
      <div class="menu-panel">
        <button class="quiet" type="button" onclick={() => menu?.close()}>Закрыть</button>
        <a class="menu-link" href="/pinned"><Icon name="pin" size={17} /> Закреплённое</a>
        <a class="menu-link" href="/archive"><Icon name="archive" size={17} /> Архив</a>
        <a class="menu-link" href="/hidden"><Icon name="eyeOff" size={17} /> Скрытое</a>
        <a class="menu-link" href="/trash"><Icon name="trash" size={17} /> Корзина</a>
        <a class="menu-link" href="/root-notes"><Icon name="notes" size={17} /> Записи без темы</a>
        <a class="menu-link" href="/recent"><Icon name="notes" size={17} /> Недавние записи</a>
        <details class="menu-settings">
          <summary>Настройки</summary>
          <a class="menu-link" href="/library"><Icon name="other" size={17} /> Управление разделами</a>
          <label><input type="checkbox" bind:checked={options.intro} onchange={() => savePreferences(options)} /> Заставка</label>
          <label><input type="checkbox" bind:checked={options.sound} onchange={() => savePreferences(options)} /> Звук заставки</label>
        </details>
        <a class="menu-link" href="/storage"><Icon name="archive" size={17} /> Хранилище</a>
        <a class="menu-link" href="/security"><Icon name="lock" size={17} /> Безопасность</a>
        <form method="POST" action="/logout" onsubmit={clearDrafts}><button type="submit"><Icon name="lock" size={17} /> Заблокировать</button></form>
      </div>
    </dialog>
  </header>

  <main class="workspace">{@render children()}</main>


</div>
{/if}
