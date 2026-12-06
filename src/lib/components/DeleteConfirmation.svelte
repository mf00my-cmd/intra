<script lang="ts">
  import { onMount } from 'svelte';
  let { label = 'Удалить', message, busy = false, delay = 10, onconfirm, oncancel }: {
    label?: string; message: string; busy?: boolean; delay?: number; onconfirm: () => void; oncancel: () => void
  } = $props();
  let countdown = $state<number>();
  const seconds = $derived(countdown ?? delay);
  onMount(() => {
    if (!delay) return;
    const end = Date.now() + delay * 1000;
    const timer = setInterval(() => {
      countdown = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      if (!countdown) clearInterval(timer);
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
