<script lang="ts">
  import { page } from '$app/state';
  import { clearDrafts } from '../../lib/library/drafts';
  import { afterNavigate } from '$app/navigation';
  import { onMount } from 'svelte';
  import TopicTree from '../../lib/components/TopicTree.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import { defaults, preferences, savePreferences } from '../../lib/preferences';
  import type { LayoutProps } from './$types';
  let { children, data }: LayoutProps = $props();
  let home = $derived(page.url.pathname === '/');
  // EntryScreen owns its header and navigation in both reading and writing modes.
  let entryRoute = $derived(page.route.id === '/(private)/entry/[id]');
  let visited = $state(false);
  let topicNavigation = $derived(page.data.topicNavigation);
  let menu = $state<HTMLDialogElement>();
  let locking = $state(false);
  function lock() { locking = true; clearDrafts(); }
  let options = $state({ ...defaults });
  afterNavigate(({from,to,type}) => {
    menu?.close();
    if(from && to && from.url.origin===to.url.origin && from.url.pathname!=='/login' && type!=='popstate') {visited=true;}
  });
  function goBack(){if(visited && window.history.length>1)window.history.back();else window.location.assign('/');}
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
<div class="shell" class:home-shell={home} class:entry-shell={entryRoute}>
  {#if !entryRoute}<header class="top" class:inner-top={!home}>
    {#if home}
      <button class="icon-button" disabled aria-label="Радио — в разработке"><Icon name="radio" /></button>
    {:else}
      <div class="identity-row"><a class="identity-wordmark internal-brand" href="/" aria-label="INTRA — главная"><span class="brand">INTRA</span></a></div>
      <nav class="section-nav-row" aria-label="Навигация раздела"><button type="button" class="icon-button" aria-label="На шаг назад" onclick={goBack}><Icon name="back" size={17} /></button></nav>
    {/if}
  </header>{/if}
  {#if !entryRoute}
    <div class="global-menu-actions">
      <button class="icon-button menu-button" type="button" aria-label="Меню" aria-haspopup="dialog"
        onclick={() => menu?.showModal()}><Icon name="more" size={20} /></button>
    </div>
    <dialog class="main-drawer" bind:this={menu} aria-label="Меню INTRA" onclick={(event) => {
      if (event.target === menu) menu?.close();
    }}>
      <div class="menu-panel">
        <button class="menu-close" type="button" aria-label="Закрыть меню" onclick={() => menu?.close()}><Icon name="close" /></button>
        {#if page.url.pathname.startsWith('/vector')}
          <a class="menu-link" href="/vector?tab=run"><Icon name="plus" size={17} /> Новый анализ</a>
          <a class="menu-link" href="/vector?tab=history"><Icon name="notes" size={17} /> История работы</a>
          <a class="menu-link" href="/vector?tab=settings"><Icon name="vector" size={17} /> Настройки Вектора</a>
          <a class="menu-link" href="/vector?tab=diagnostics"><Icon name="other" size={17} /> Диагностика</a>
          <a class="menu-link" href="/vector?tab=profiles"><Icon name="other" size={17} /> Профили</a>
          <a class="menu-link" href="/vector?tab=directions"><Icon name="pin" size={17} /> Ориентиры</a>
          <a class="menu-link" href="/vector/research?view=library"><Icon name="notes" size={17} /> Научная база</a>
        {:else}
        {#if !topicNavigation && page.url.pathname !== '/notes'}<a class="menu-link" href="/search"><Icon name="search" size={17} /> Поиск записей</a>{/if}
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
        {/if}
      </div>
    </dialog>
  {/if}

  <main class="workspace">
    {#if !entryRoute && (topicNavigation || page.url.pathname === '/notes')}
      <nav class="topic-tools" aria-label="Инструменты заметок">
        <a class="icon-button topic-search" href={page.data.topic ? '/search?section=' + page.data.topic.id : '/search'} aria-label={page.data.topic ? 'Поиск в теме' : 'Поиск'}><Icon name="search" /></a>
        {#if topicNavigation}
          <TopicTree drawer current={topicNavigation.current} path={topicNavigation.path} sections={topicNavigation.sections} />
        {/if}
      </nav>
    {/if}
    {@render children()}
  </main>


</div>
{/if}

<style>
  .entry-shell .workspace {padding-top:0;}
  .shell:not(.entry-shell) .workspace {padding-bottom:calc(88px + env(safe-area-inset-bottom));}
  .global-menu-actions {position:fixed;right:max(16px,calc((100vw - 860px) / 2));bottom:max(12px,env(safe-area-inset-bottom));z-index:5;}
  .global-menu-actions .menu-button {width:48px;height:48px;border:1px solid #252525;border-radius:50%;background:#0b0b0b;color:#ddd;}
  .topic-tools {display:flex;align-items:center;gap:16px;margin-bottom:16px;}
  .topic-search {width:48px;height:48px;flex-shrink:0;}
  .top .icon-button {width:48px;height:48px;}
  .section-nav-row {display:flex;align-items:center;min-height:48px;margin-top:8px;}
</style>
