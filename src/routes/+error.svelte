<script lang="ts">
  import { page } from '$app/state';
</script>

<svelte:head><title>INTRA · Ошибка</title></svelte:head>
<main class="login">
  <div class="login-inner">
    <h1>{page.status === 404 ? 'Страница не найдена' : 'Не удалось открыть страницу'}</h1>
    <a href="/">Вернуться на главную</a>
  </div>
</main>
