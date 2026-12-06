<script lang="ts">
  import { page } from '$app/state';
  let { current, more, parameter = 'p' }: { current: number; more: boolean; parameter?: string } = $props();
  function link(value: number) {
    const next = new URLSearchParams(page.url.searchParams.toString());
    if (value === 1) next.delete(parameter);
    else next.set(parameter, String(value));
    return '?' + next.toString();
  }
</script>
{#if current > 1 || more}
  <nav class="pagination" aria-label="Страницы каталога">
    {#if current > 1}<a class="quiet" href={link(current - 1)}>Назад</a>{/if}
    <span>Страница {current}</span>
    {#if more}<a class="quiet" href={link(current + 1)}>Дальше</a>{/if}
  </nav>
{/if}
