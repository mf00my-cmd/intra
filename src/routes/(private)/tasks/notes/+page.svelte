<script lang="ts">
  import EntryList from '../../../../lib/components/EntryList.svelte';
  import Pagination from '../../../../lib/components/Pagination.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>
<a class="back" href="/tasks">Задачи</a>
<h1>Записи раздела</h1>
<EntryList items={data.results.items} sections={data.sections} editable />
<Pagination current={data.page} more={data.results.more} />
