<script lang="ts">
  import EntryList from '../../../lib/components/EntryList.svelte';
  import NewEntry from '../../../lib/components/NewEntry.svelte';
  import Pagination from '../../../lib/components/Pagination.svelte';
  import Icon from '../../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>

<svelte:head><title>INTRA · Записи без темы</title></svelte:head>
<a class="back" href="/notes"><Icon name="back" size={19} />Темы</a>
<div class="page-heading section-heading library-heading">
  <h1>Записи без темы</h1>
  <NewEntry section="notes" />
</div>
<EntryList items={data.results.items} sections={data.sections} editable manual empty="Записей без темы нет." />
<Pagination current={data.page} more={data.results.more} />
