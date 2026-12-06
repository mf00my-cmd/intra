<script lang="ts">
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
  const format = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
</script>
<svelte:head><title>INTRA · Хранилище</title></svelte:head>
<div class="page-heading"><h1>Хранилище</h1></div>
<dl>
  <dt>Вложения</dt><dd>{data.files} · {format.format(data.used / 1024 ** 2)} МБ</dd>
  <dt>Свободно на диске</dt><dd>{format.format(data.available / 1024 ** 3)} ГБ</dd>
</dl>
