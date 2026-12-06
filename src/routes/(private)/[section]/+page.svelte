<script lang="ts">
  import NewSubsection from '../../../lib/components/NewSubsection.svelte';
  import Icon from '../../../lib/components/Icon.svelte';
  import EntryList from '../../../lib/components/EntryList.svelte';
  import SectionCards from '../../../lib/components/SectionCards.svelte';
  import Pagination from '../../../lib/components/Pagination.svelte';
  import NewEntry from '../../../lib/components/NewEntry.svelte';
  import { sectionPath } from '../../../lib/library/model';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
  let title = $derived(data.section?.name ?? (data.state === 'archive' ? 'Архив' : 'Корзина'));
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
<div class="page-heading section-heading library-heading">
  <h1>{title}</h1>
  {#if data.section}<div class="library-utilities section-primary"><NewEntry section={data.section.id} />{#key data.section.id}<NewSubsection parent={data.section.id} parentName={data.section.name} />{/key}</div>{/if}
</div>

{#if data.state === 'active'}
  <nav class="library-tabs" aria-label="Режим библиотеки">
    {#each [['sections','Разделы'],['all','Все записи'],['dates','По датам'],['recent','Недавние']] as [id, label]}
      <a href={'?mode=' + id} aria-current={data.mode === id ? 'page' : undefined}>{label}</a>
    {/each}
  </nav>
{:else}
  <nav class="library-tabs" aria-label="Хранилище">
    <a href="/archive" aria-current={data.state === 'archive' ? 'page' : undefined}>Архив</a>
    <a href="/trash" aria-current={data.state === 'trash' ? 'page' : undefined}>Корзина</a>
  </nav>
{/if}

{#if data.pinned.length && data.section}
  <section class="library-block"><h2>Закреплённые</h2><EntryList items={data.pinned} sections={data.sections} pinScope={data.section.id} /></section>
{/if}
{#if data.section && data.mode === 'sections' && data.children.length}
  <section class="library-block">
    <h2>Подразделы</h2>
    <SectionCards items={data.children} counts={data.counts} sections={data.sections} />
  </section>
{/if}

{#if data.mode === 'dates'}
  <section class="library-block">
    <div class="library-heading">
      <h2>{data.period ? periodLabel(data.period) : 'Годы'}</h2>
      {#if data.period}<a class="quiet" href={'?mode=dates&date=' + periodUp}>Выше</a>{/if}
    </div>
    {#if data.period.length === 10}
      <EntryList items={data.results.items} sections={data.sections} editable />
      <Pagination current={data.page} more={data.results.more} />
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
    <div class="library-heading">
      <h2>{data.state === 'trash' ? 'Удалённые записи' : 'Каталог'}</h2>
      {#if data.section && data.results.items.length}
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
    </div>
    <EntryList items={data.results.items} sections={data.sections} editable={data.state === 'active'}
      manual={data.state === 'active' && data.sort === 'manual' && data.mode === 'sections'}
      empty={data.state === 'trash' ? 'Корзина пуста.' : data.state === 'archive' ? 'Архив пуст.' : 'Записей пока нет.'} />
    <Pagination current={data.page} more={data.results.more} />
  </section>
{/if}
