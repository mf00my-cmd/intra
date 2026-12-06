<script lang="ts">
  import SectionRecovery from '../../../lib/components/SectionRecovery.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>
<svelte:head><title>INTRA · Скрытое</title></svelte:head>
<div class="page-heading section-heading"><h1>Скрытое</h1></div>
{#if data.items.length}<SectionRecovery items={data.items} hidden />{:else}<p class="library-empty">Скрытых тем пока нет.</p>{/if}
