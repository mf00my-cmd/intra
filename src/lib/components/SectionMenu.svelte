<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import { sectionIcons, sectionName } from '../library/model';
  import type { Section } from '../library/model';
  import Icon from './Icon.svelte';
  let { item, sections = [], parent }: { item?: Section; sections?: Section[]; parent?: string } = $props();
  let dialog: HTMLDialogElement;
  let mode = $state('');
  let name = $state('');
  let icon = $state('other');
  let location = $state('');
  let error = $state('');
  let busy = $state(false);
  function open() {
    mode = item ? 'menu' : 'create';
    name = item?.name ?? '';
    icon = item?.icon ?? 'other';
    location = item?.parent_id ?? parent ?? '';
    error = '';
    dialog.showModal();
  }
  function allowed(section: Section) {
    let candidate: Section | undefined = section;
    while (candidate) {
      if (candidate.id === item?.id) return false;
      const ancestor: string | null = candidate.parent_id;
      candidate = sections.find(({ id }) => id === ancestor);
    }
    return true;
  }
  async function submit(command: Record<string, unknown>) {
    if (busy) return;
    busy = true;
    error = '';
    try { await change({ id: item?.id, ...command }); dialog.close(); await invalidateAll(); }
    catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
</script>

{#if item}
  <button class="icon-button context-trigger" aria-label={'Действия раздела «' + item.name + '»'} onclick={open}><Icon name="more" size={20} /></button>
{:else}
  <button class="quiet" onclick={open}><Icon name="plus" size={17} />Подраздел</button>
{/if}
<dialog class="context-sheet" bind:this={dialog} aria-label={item?.name ?? 'Новый подраздел'}>
  <header><h2>{item?.name ?? 'Новый подраздел'}</h2><button class="quiet" onclick={() => dialog.close()}>Закрыть</button></header>
  {#if mode === 'menu'}
    <div class="context-options">
      <button onclick={() => mode = 'name'}>Переименовать</button>
      <button onclick={() => mode = 'icon'}>Изменить иконку</button>
      <button onclick={() => mode = 'move'}>Переместить</button>
      <details><summary>Изменить порядок</summary>
        <button disabled={busy} onclick={() => submit({ action: 'sectionOrder', direction: 'up' })}>Выше</button>
        <button disabled={busy} onclick={() => submit({ action: 'sectionOrder', direction: 'down' })}>Ниже</button>
      </details>
      <button onclick={() => mode = 'delete'}>Удалить раздел</button>
    </div>
  {:else if mode === 'delete'}
    <p>Удалить пустой раздел? Записи и подразделы защищены от удаления.</p>
    <button class="quiet strong" disabled={busy} onclick={() => submit({ action: 'sectionDelete' })}>Подтвердить удаление</button>
  {:else}
    <form class="stack-form" onsubmit={(event) => {
      event.preventDefault();
      void submit({ action: 'section', name, icon, parent: location || null });
    }}>
      {#if mode === 'name' || mode === 'create'}
        <label>Название<input required maxlength="80" bind:value={name} /></label>
      {:else if mode === 'icon'}
        <label>Иконка<select bind:value={icon}>
          {#each sectionIcons as [id, label]}<option value={id}>{label}</option>{/each}
        </select></label>
      {:else}
        <label>Расположение<select bind:value={location}>
          <option value="">Главная</option>
          {#each sections.filter(allowed) as section (section.id)}<option value={section.id}>{sectionName(section, sections)}</option>{/each}
        </select></label>
      {/if}
      <button class="quiet strong" disabled={busy}>{item ? 'Сохранить' : 'Создать подраздел'}</button>
    </form>
  {/if}
  {#if error}<p class="library-alert" role="alert">{error}</p>{/if}
</dialog>
