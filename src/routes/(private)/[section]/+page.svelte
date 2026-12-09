<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import ContextExchange from '../../../lib/components/ContextExchange.svelte';
  import Connections from '../../../lib/components/Connections.svelte';
  import { invalidateAll } from '$app/navigation';
  import { change } from '../../../lib/library/client';
  import DeleteConfirmation from '../../../lib/components/DeleteConfirmation.svelte';
  import SectionRecovery from '../../../lib/components/SectionRecovery.svelte';
  import TaskList from '../../../lib/components/TaskList.svelte';
  import Icon from '../../../lib/components/Icon.svelte';
  import EntryList from '../../../lib/components/EntryList.svelte';
  import SectionCards from '../../../lib/components/SectionCards.svelte';
  import NewEntry from '../../../lib/components/NewEntry.svelte';
  import NewSubsection from '../../../lib/components/NewSubsection.svelte';
  import TopicTree from '../../../lib/components/TopicTree.svelte';
  import Pagination from '../../../lib/components/Pagination.svelte';
  import { sectionPath } from '../../../lib/library/model';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
  let title = $derived(data.section?.name ?? (data.state === 'archive' ? 'Архив' : 'Корзина'));
  let clearDialog = $state<HTMLDialogElement>();
  let clearError = $state('');
  let clearing = $state(false);
  async function clearTrash() {
    if (clearing) return;
    clearing = true;
    clearError = '';
    try { await change({ action:'emptyTrash',confirm:true }); clearDialog?.close(); await invalidateAll(); }
    catch (reason) { clearError = (reason as Error).message; }
    finally { clearing = false; }
  }
  let filters = $state<HTMLDialogElement>();
  function dateRange(days:number) {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate()-days+1);
    const localDate = (d:Date) => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    return [localDate(start),localDate(end)];
  }
  let filterPeriod = $derived.by(() => {
    if (!data.from && !data.to) return 'all';
    if ([7,30].some(days => {const [from,to]=dateRange(days);return data.from===from && data.to===to;})) return data.from===dateRange(7)[0]?'week':'month';
    return 'custom';
  });
  async function setPeriod(period:string) {
    if(period==='custom') { filters?.querySelector<HTMLInputElement>('input[name="from"]')?.focus(); return; }
    const params=new URLSearchParams(page.url.searchParams.toString());
    params.delete('p');
    params.delete('from');params.delete('to');
    if(period!=='all'){const [from,to]=dateRange(period==='week'?7:30);params.set('from',from);params.set('to',to);}
    try {localStorage.setItem('intra-topic-filter:'+data.section?.id,params.toString());} catch {}
    await goto('?'+params.toString(),{replace:true,reset:false});
  }
  const filterNames = ['sort', 'from', 'to', 'pinned', 'assets'];
  $effect(() => {
    const section = data.section;
    if (!data.topic || !section) return;
    try {
      localStorage.setItem('intra-topic-last:' + data.topic.id, section.id);
      if (filterNames.some((name) => page.url.searchParams.has(name))) {
        const saved = new URLSearchParams();
        for (const name of filterNames) {
          const value = page.url.searchParams.get(name);
          if (value) saved.set(name, value);
        }
        localStorage.setItem('intra-topic-filter:' + section.id, saved.toString());
      } else {
        const saved = localStorage.getItem('intra-topic-filter:' + section.id);
        if (saved && !page.url.search) void goto('?' + saved, { replace: true, reset: false });
      }
    } catch { /* Navigation remains available without local preferences. */ }
  });
  async function applyFilters(event: Event) {
    const form = event.currentTarget as HTMLFormElement;
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(form)) if (typeof value === 'string' && value) params.set(key, value);
    await goto('?' + params.toString(), { replace: true, reset: false });
  }
  let sortValue = $derived(data.sort);
  let periodUp = $derived(data.period.split('-').slice(0, -1).join('-'));
  function periodLabel(period: string) {
    if (period.length === 4) return period;
    const date = new Date(period.length === 7 ? period + '-01T12:00:00Z' : period + 'T12:00:00Z');
    return new Intl.DateTimeFormat('ru-RU', period.length === 7
      ? { month: 'long', year: 'numeric', timeZone: 'UTC' }
      : { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(date);
  }
</script>

<svelte:head><title>INTRA · {title}</title></svelte:head>
{#if data.path.length}
  <nav class="crumbs" aria-label="Путь к разделу"><a href="/">Главная</a>
    {#each data.path as ancestor (ancestor.id)}<span aria-hidden="true">/</span><a href={sectionPath(ancestor)}>{ancestor.name}</a>{/each}
  </nav>
{:else}
  <a class="back" href="/"><Icon name="back" size={19} />Главная</a>
{/if}
{#if data.topic && data.section}
  <dialog class="context-sheet" bind:this={filters} aria-label="Фильтры каталога">
    <header><h2>Фильтры</h2><button class="quiet" onclick={() => filters?.close()}>Готово</button></header>
    <div class="filter-periods" aria-label="Период">
      {#each [['all','Всё'],['week','Неделя'],['month','30 дней'],['custom','Даты']] as [value,label]}
        <button type="button" class="period-pill" aria-pressed={filterPeriod===value} onclick={()=>setPeriod(value)}>{label}</button>
      {/each}
    </div>
    <form class="catalog-filters" onchange={applyFilters} onsubmit={(event) => event.preventDefault()}>
      <label>Сортировка <select name="sort" value={data.sort}>
        <option value="new">Сначала новые</option><option value="old">Сначала старые</option>
        <option value="title">По названию</option><option value="updated">По изменению</option>
        <option value="manual">Вручную</option>
      </select></label>
      <label><span><input type="checkbox" name="pinned" value="1" checked={data.onlyPinned} /> Только закреплённые</span></label>
      <label><span><input type="checkbox" name="assets" value="1" checked={data.withAssets} /> С вложениями</span></label>
      <label>Созданы с <input type="date" name="from" value={data.from} /></label>
      <label>Созданы по <input type="date" name="to" value={data.to} /></label>
    </form>
  </dialog>
{/if}
{#if data.section?.id === 'notes'}
  <h1 class="sr-only">{title}</h1>
  <TopicTree sections={data.sections} />
{:else}
  <div class="page-heading section-heading library-heading">
    <h1>{title}</h1>
    {#if data.topic && data.section}
      <div class="library-utilities">
        <button class="icon-button" class:filter-active={filterNames.some(name=>page.url.searchParams.has(name))} aria-label="Фильтры каталога" onclick={() => filters?.showModal()}><Icon name="sort" /></button>
        <Connections object={{ kind: 'section', id: data.section.id }} />
        <NewEntry section={data.section.id} />
      </div>
    {/if}
  </div>
{/if}

{#if data.topic && data.section}
  <TopicTree current={data.section} path={data.path} sections={data.sections} root={data.section.id} />
  <ContextExchange kind="section" id={data.section.id} />
{/if}
{#if data.state === 'trash' && data.trashCount}
  <button class="quiet danger-action" onclick={() => { clearError = ''; clearDialog?.showModal(); }}><Icon name="trash" size={17} />Очистить всё</button>
  <dialog class="context-sheet" aria-label="Очистить корзину" bind:this={clearDialog}>
    <header><h2>Очистить корзину?</h2></header>
    <DeleteConfirmation label="Очистить всё" message={'Объектов в корзине: ' + data.trashCount + '. Удаление необратимо. Общие оригиналы сохранятся.'}
      busy={clearing} onconfirm={clearTrash} oncancel={() => clearDialog?.close()} />
    {#if clearError}<p role="alert">{clearError}</p>{/if}
  </dialog>
  {#if data.foldersTrash.length}<section class="library-block"><h2>Папки материалов</h2>
    {#each data.foldersTrash as folder (folder.id)}
      <button class="back task-create" onclick={async () => {
        try { await change({action:'folderState',id:folder.id,state:'active'}); await invalidateAll(); }
        catch (reason) { clearError = (reason as Error).message; }
      }}><Icon name="back" />Восстановить «{folder.name}»</button>
    {/each}
  </section>{/if}
  {#if data.materialsTrash.items.length}<section class="library-block"><h2>Удалённые материалы</h2>
    {#each data.materialsTrash.items as item (item.id)}<a class="material-result" href={'/materials/item/' + item.id}>{item.title}</a>{/each}
    <Pagination current={data.page} more={data.materialsTrash.more} />
  </section>{/if}
  {#if clearError}<p role="alert">{clearError}</p>{/if}
  {#if data.trashRoots.length}<section class="library-block"><h2>Темы и подтемы</h2><SectionRecovery items={data.trashRoots} /></section>{/if}
{/if}
{#if data.taskItems.length}<section class="library-block"><h2>Задачи</h2><TaskList items={data.taskItems} /></section>{/if}

{#if data.section?.id !== 'notes'}
{#if data.section?.id === 'materials'}
  <nav class="library-tabs" aria-label="Типы материалов">
    {#each [['photo','Фото'],['video','Видео'],['gif','GIF']] as [kind, label]}
      <a href={'?kind=' + kind} aria-current={data.mediaKind === kind ? 'page' : undefined}>{label}</a>
    {/each}
  </nav>
  {#if data.media}
    {#if data.media.items.length}
      <ul class="material-grid">{#each data.media.items as asset (asset.id)}
        <li>
          {#if asset.kind === 'image'}
            <a href={'/media/' + asset.id}><img loading="lazy" src={'/media/' + asset.id} alt={asset.filename} /></a>
          {:else}
            <!-- svelte-ignore a11y_media_has_caption -->
            <video controls playsinline preload="none" src={'/media/' + asset.id} aria-label={asset.filename}></video>
          {/if}
          <small>{asset.filename}</small>
        </li>
      {/each}</ul>
      <Pagination current={data.page} more={data.media.more} />
    {:else}<p class="library-empty">Файлов пока нет.</p>{/if}
  {/if}
{/if}
{#if data.section?.id === 'tasks' && !data.results.items.length && !data.children.length && !data.pinned.length}
  <p class="library-empty">Календарь в разработке.</p>
{:else if data.section?.id !== 'materials' || (!data.media && (data.results.items.length || data.children.length || data.pinned.length))}
{#if data.section && data.state === 'active' && !data.topic}
  <div class="library-utilities">
    <NewEntry section={data.section.id} />
    <NewSubsection parent={data.section.id} />
    <Connections object={{ kind: 'section', id: data.section.id }} />
  </div>
{/if}

{#if data.state === 'active' && !data.topic}
  <nav class="library-tabs" aria-label="Режим библиотеки">
    {#each [['sections','Разделы'],['all','Все записи'],['dates','По датам']] as [id, label]}
      <a href={'?mode=' + id} aria-current={data.mode === id ? 'page' : undefined}>{label}</a>
    {/each}
  </nav>
{:else if data.state !== 'active'}
  <nav class="library-tabs" aria-label="Хранилище">
    <a href="/archive" aria-current={data.state === 'archive' ? 'page' : undefined}>Архив</a>
    <a href="/trash" aria-current={data.state === 'trash' ? 'page' : undefined}>Корзина</a>
  </nav>
{/if}

{#if data.pinned.length && data.section}
  <section class="library-block"><h2>Закреплённые</h2><EntryList items={data.pinned} sections={data.sections} pinScope={data.section.id} /></section>
{/if}
{#if data.section && data.mode === 'sections' && data.children.length && !data.topic}
  <section class="library-block">
    <h2>Подразделы</h2>
    <SectionCards items={data.children} counts={data.counts} sections={data.sections} />
  </section>
{/if}

{#if data.includedTasks.length}<section class="library-block"><h2>Задачи</h2><TaskList items={data.includedTasks} /></section>{/if}
{#if data.included.length && !data.topic}
  <ul class="entry-list included-sections" aria-label="Включённые темы">
    {#each data.included as item (item.id)}
      <li><a class="entry-link" href={item.href}><Icon name="link" size={16} /><strong>{item.title}</strong></a></li>
    {/each}
  </ul>
{/if}

{#if data.mode === 'dates'}
  <section class="library-block">
    <div class="library-heading">
      <h2>{data.period ? periodLabel(data.period) : 'Годы'}</h2>
      {#if data.period}<a class="quiet" href={'?mode=dates&date=' + periodUp}>Выше</a>{/if}
    </div>
    {#if data.period.length === 10}
      <EntryList items={data.results.items} sections={data.sections} editable />
      <Pagination current={data.page} more={data.results.more || data.taskMore} />
    {:else if data.periods.length}
      <ul class="entry-list">{#each data.periods as item (item.period)}
        <li><a href={'?mode=dates&date=' + item.period} class="entry-link"><strong>{periodLabel(item.period)}</strong><small>{item.count}</small></a></li>
      {/each}</ul>
    {:else}<p class="library-empty">Записей пока нет.</p>{/if}
  </section>
{:else if data.mode === 'recent'}
  <section class="library-block"><h2>Недавние просмотры</h2><EntryList items={data.recent} sections={data.sections} empty="Открытые записи появятся здесь." /></section>
{:else}
  <section class="library-block">
    {#if !data.topic}<div class="library-heading">
      {#if data.state === 'trash'}<h2>Удалённые записи</h2>{/if}
      {#if data.section && !data.topic && data.results.items.length}
        <form class="catalog-sort" method="GET" action={sectionPath(data.section)}>
          <input type="hidden" name="mode" value={data.mode} />
          <label class="sr-only" for="sort">Сортировка</label>
          <select id="sort" name="sort" bind:value={sortValue}
            onchange={(event) => event.currentTarget.form?.requestSubmit()}>
            <option value="new">Сначала новые</option><option value="old">Сначала старые</option>
            <option value="updated">По изменению</option>{#if data.mode === "sections"}<option value="manual">Вручную</option>{/if}
          </select>
        </form>
      {/if}
    </div>{/if}
    <EntryList items={data.results.items} sections={data.sections} catalogScope={data.topic ? data.section?.id : undefined} editable={data.state === 'active'}
      manual={data.state === 'active' && data.sort === 'manual' && data.mode === 'sections'}
      empty={data.state === 'trash' ? 'Корзина пуста.' : data.state === 'archive' ? 'Архив пуст.' : 'Записей пока нет.'} />
    <Pagination current={data.page} more={data.results.more || data.taskMore} />
  </section>
{/if}

{/if}
{/if}

<style>
.filter-periods {display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 20px;}
.period-pill {min-height:44px;padding:0 12px;border:1px solid #303030;border-radius:999px;background:#101010;color:#bbb;font:inherit;font-size:.85rem;}
.period-pill[aria-pressed="true"] {background:#E7DCC6;color:#17140f;border-color:#E7DCC6;}
.library-utilities {gap:16px;}
.library-utilities .icon-button {width:48px;height:48px;}
.filter-active {color:#BAA578;}
</style>
