<script lang="ts">
  import { clearDrafts } from '../../../lib/library/drafts';
  import Icon from '../../../lib/components/Icon.svelte';
</script>
<svelte:head><title>INTRA · Безопасность</title></svelte:head>
<div class="page-heading"><h1>Безопасность</h1></div>
<p class="library-empty">Вход по паролю владельца. Пароль меняется на сервере.</p>
<form method="POST" action="/logout" onsubmit={clearDrafts}>
  <button class="quiet" type="submit"><Icon name="lock" size={17} /> Заблокировать INTRA</button>
</form>
