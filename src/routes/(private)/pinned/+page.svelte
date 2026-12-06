<script lang="ts">
  import EntryList from '../../../lib/components/EntryList.svelte';
  import TaskList from '../../../lib/components/TaskList.svelte';
  import Icon from '../../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>

<svelte:head><title>INTRA · Закреплённое</title></svelte:head>
<a class="back" href="/"><Icon name="back" size={18} />Главная</a>
<div class="section-heading page-heading"><h1>Закреплённые</h1></div>
<EntryList items={data.items} sections={data.sections} pinScope="" empty="Закреплённых записей пока нет." />

{#if data.tasks.length}<section class="library-block"><h2>Задачи</h2><TaskList items={data.tasks} /></section>{/if}
