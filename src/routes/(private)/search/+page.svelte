<script lang="ts">
  import TaskList from '../../../lib/components/TaskList.svelte';
  import Icon from '../../../lib/components/Icon.svelte';
  import EntryList from '../../../lib/components/EntryList.svelte';
  import Pagination from '../../../lib/components/Pagination.svelte';
  import { sectionName } from '../../../lib/library/model';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>

<svelte:head><title>INTRA · Поиск</title></svelte:head>
<a class="back" href="/"><Icon name="back" size={19} /> Главная</a>
<div class="page-heading section-heading"><h1>Поиск</h1></div>
<form method="GET" class="stack-form library-block">
  <div class="search-bar">
    <label class="sr-only" for="query">Что найти</label>
    <input id="query" type="search" name="q" value={data.q} maxlength="180" placeholder="Название или текст" />
    <button class="quiet strong" type="submit"><Icon name="search" size={18} /> Найти</button>
  </div>
  <details class="search-options" open={Boolean(data.from || data.to || data.section || data.scope !== 'both')}>
    <summary>Фильтры и сортировка</summary>
    <div class="form-pair">
      <label>Раздел <select name="section" value={data.section}>
        <option value="">Все разделы</option>
        {#each data.sections as section (section.id)}<option value={section.id}>{sectionName(section, data.sections)}</option>{/each}
      </select></label>
      <label>Где искать <select name="scope" value={data.scope}>
        <option value="both">Везде, включая архив</option><option value="active">Активные</option><option value="archive">Только архив</option>
      </select></label>
      <label>Созданы с <input type="date" name="from" value={data.from} /></label>
      <label>Созданы по <input type="date" name="to" value={data.to} /></label>
      <label>Порядок <select name="sort" value={data.sort}>
        <option value="relevance">По релевантности</option><option value="new">Сначала новые</option><option value="old">Сначала старые</option><option value="updated">По изменению</option>
      </select></label>
    </div>
  </details>
</form>
{#if data.topics.length}
  <section class="library-block"><h2>Темы и подтемы</h2>
    <ul class="entry-list">{#each data.topics as topic (topic.id)}
      <li><a class="entry-link" href={'/' + topic.id}>{sectionName(topic, data.sections)}</a></li>
    {/each}</ul>
  </section>
{/if}
{#if data.materials.items.length}<section class="library-block"><h2>Материалы</h2>
  {#each data.materials.items as item (item.id)}<a class="material-result" href={'/materials/item/' + item.id}>{item.title}</a>{/each}
</section>{/if}
{#if data.tasks.items.length}<section class="library-block"><h2>Задачи</h2><TaskList items={data.tasks.items} /></section>{/if}
{#if data.searched}
  <section class="library-block"><h2>Результаты</h2>
    {#if data.results.items.length || (!data.topics.length && !data.tasks.items.length && !data.materials.items.length)}<EntryList items={data.results.items} sections={data.sections} showPreview query={data.q} empty="Совпадений нет." />{/if}
    <Pagination current={data.page} more={data.results.more || data.moreTopics || data.tasks.more || data.materials.more} />
  </section>
{/if}
