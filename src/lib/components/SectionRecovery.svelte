<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import Icon from './Icon.svelte';
  let { items, hidden = false }: { items: { id: string; name: string; icon: string }[]; hidden?: boolean } = $props();
  let error = $state('');
  async function restore(id: string) {
    error = '';
    try { await change({ action: 'sectionVisibility', id, visibility: 'visible' }); await invalidateAll(); }
    catch (reason) { error = (reason as Error).message; }
  }
</script>

<ul class="entry-list">
  {#each items as item (item.id)}
    <li><span class="recovery-title"><Icon name={item.icon} size={19} />{item.name}</span>
      <button class="icon-button" aria-label={(hidden ? 'Показать «' : 'Восстановить «') + item.name + '»'}
        onclick={() => restore(item.id)}><Icon name={hidden ? 'eye' : 'back'} size={19} /></button></li>
  {/each}
</ul>
{#if error}<p role="alert">{error}</p>{/if}
