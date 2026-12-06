<script lang="ts">
  import { page } from '$app/state';
  import { tick } from 'svelte';
  import { goto, invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import Icon from './Icon.svelte';
  let { parent, parentName }: { parent: string; parentName: string } = $props();
  let open = $state(false);
  let title = $state('');
  let busy = $state(false);
  let input = $state<HTMLInputElement>();
  let trigger = $state<HTMLButtonElement>();
  let error = $state('');
  let notice = $state('');

  async function start() {
    open = true;
    notice = '';
    await tick();
    input?.focus();
  }

  async function close() {
    open = false;
    title = '';
    error = '';
    await tick();
    trigger?.focus();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    busy = true;
    error = '';
    try {
      const label = title.trim();
      await change({ action: 'section', name: label, parent, icon: 'other' });
      const mode = page.url.searchParams.get('mode');
      if (mode && mode !== 'sections') await goto('/' + parent, { invalidateAll: true });
      else await invalidateAll();
      notice = 'Создан подраздел «' + label + '»';
      await close();
    } catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
</script>

{#if !open}
  <button class="quiet" type="button" bind:this={trigger} onclick={start}><Icon name="plus" size={17} />Подраздел</button>
{/if}
{#if open}
  <form class="inline-subsection stack-form" onsubmit={submit} aria-label="Новый подраздел">
    <label>Название подраздела
      <input bind:this={input} bind:value={title} required maxlength="80" enterkeyhint="done" placeholder="Например, Идеи" />
    </label>
    <div class="library-utilities">
      <button class="quiet strong" disabled={busy || !title.trim()}>Создать в «{parentName}»</button>
      <button class="quiet" type="button" disabled={busy} onclick={close}>Отмена</button>
    </div>
    {#if error}<p role="alert" class="library-alert">{error}</p>{/if}
  </form>
{/if}
{#if notice}<span class="sr-only" role="status">{notice}</span>{/if}
