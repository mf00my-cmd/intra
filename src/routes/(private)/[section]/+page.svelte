<script lang="ts">
  import Icon from '../../../lib/components/Icon.svelte';
  import type { PageData } from './$types';
  let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>INTRA · {data.section.title}</title></svelte:head>

<a class="back" href="/"><Icon name="back" size={19} /> Главная</a>
<div class="page-heading section-heading"><h1>{data.section.title}</h1></div>
<div class="section-empty">
  <span class="card-icon"><Icon name={data.section.icon} size={24} /></span>
  <p>Раздел в разработке</p>
</div>
