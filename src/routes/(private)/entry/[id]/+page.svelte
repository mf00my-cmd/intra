<script lang="ts">
  import EntryScreen from '../../../../lib/components/EntryScreen.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>

{#key data.entry.id}<EntryScreen {data} />{/key}
