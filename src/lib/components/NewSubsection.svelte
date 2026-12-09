<script lang="ts">
  import { tick } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import Icon from './Icon.svelte';
  let { parent, tree = false }: { parent: string; tree?: boolean } = $props();
  let label = $derived(parent === 'notes' ? 'Новая тема' : 'Новая подтема');
  let triggerLabel = $derived(parent === 'notes' ? 'Создать тему' : 'Создать подтему');
  let title = $state('');
  let busy = $state(false);
  let error = $state('');
  let dialog: HTMLDialogElement;
  let input: HTMLInputElement;

  async function open() {
    title = '';
    error = '';
    dialog.showModal();
    await tick();
    input.focus();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    busy = true;
    try {
      await change({ action: 'section', name: title.trim(), parent, icon: 'other' });
      await invalidateAll();
      dialog.close();
    } catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
</script>

<button class={tree ? "tree-create" : "quiet"} type="button" onclick={open}><Icon name="plus" size={17} />{triggerLabel}</button>
<dialog class="context-popup" bind:this={dialog} aria-label={label}>
  <form class="stack-form" onsubmit={submit}>
    <h2>{label}</h2>
    <label>Название<input bind:this={input} bind:value={title} required maxlength="80" enterkeyhint="done" /></label>
    {#if error}<p role="alert" class="library-alert">{error}</p>{/if}
    <div class="library-utilities popup-buttons">
      <button class="quiet" type="button" disabled={busy} onclick={() => dialog.close()}>Отмена</button>
      <button class="quiet" disabled={busy || !title.trim()}>Создать</button>
    </div>
  </form>
</dialog>
