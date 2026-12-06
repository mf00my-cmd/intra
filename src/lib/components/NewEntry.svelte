<script lang="ts">
  import { goto } from '$app/navigation';
  import { change } from '../library/client';
  import { entryPath } from '../library/model';
  import Icon from './Icon.svelte';
  let { section, icon = false }: { section?: string; icon?: boolean } = $props();
  let message = $state('');
  let busy = $state(false);

  async function create() {
    if (busy) return;
    busy = true;
    try {
      const result = await change<{ id: string }>({ action: 'create', section });
      await goto(entryPath(result.id) + '?edit=1', { invalidateAll: true });
    } catch (error) {
      message = (error as Error).message;
    } finally { busy = false; }
  }
</script>
{#if message}<p role="alert" class={icon ? 'dock-message' : 'library-alert'}>{message}</p>{/if}
<button type="button" class={icon ? 'create' : 'quiet strong'} disabled={busy}
  aria-label="Новая запись" onclick={create}>
  <Icon name="plus" size={icon ? 22 : 17} />{#if !icon}Новая запись{/if}
</button>
