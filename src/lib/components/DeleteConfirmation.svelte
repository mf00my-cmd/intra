<script lang="ts">
  import { onMount } from 'svelte';
  let { label = 'Удалить', message, busy = false, onconfirm, oncancel }: {
    label?: string; message: string; busy?: boolean; onconfirm: () => void; oncancel: () => void
  } = $props();
  let seconds = $state(10);
  onMount(() => {
    const end = Date.now() + 10_000;
    const timer = setInterval(() => {
      seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      if (!seconds) clearInterval(timer);
    }, 150);
    return () => clearInterval(timer);
  });
</script>

<p class="delete-warning">{message}</p>
<div class="delete-actions">
  <button class="quiet danger-action" type="button" disabled={busy || seconds > 0} onclick={onconfirm}>
    {label}{seconds ? ' · ' + seconds : ''}
  </button>
  <button class="quiet" type="button" onclick={oncancel} disabled={busy}>Отмена</button>
</div>
