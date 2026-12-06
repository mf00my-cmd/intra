<script lang="ts">
  import Icon from '../../lib/components/Icon.svelte';
  import EntryList from '../../lib/components/EntryList.svelte';
  import SectionCards from '../../lib/components/SectionCards.svelte';
  import { descriptions } from '../../lib/library/model';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>

<svelte:head><title>INTRA · Главная</title></svelte:head>
<div class="page-heading">
  <h1>Личное<br class="mobile-break" /> пространство</h1>
</div>

<nav aria-label="Разделы">
  <SectionCards items={data.roots} home />
  <a class="archive" href="/archive">
    <span class="card-icon"><Icon name="archive" size={22} /></span>
    <div><h2>Архив</h2><p>{descriptions.archive}</p></div>
    <span class="archive-arrow"><Icon name="chevron" size={18} /></span>
  </a>
</nav>
{#if data.pins.length}
  <section class="library-block"><h2>Закреплённые</h2><EntryList items={data.pins} sections={data.sections} pinScope="" /></section>
{/if}
{#if data.recent.length}
  <section class="library-block"><h2>Последние записи</h2><EntryList items={data.recent} sections={data.sections} /></section>
{/if}
