<script lang="ts">
  import Connections from './Connections.svelte';
  import IconPicker from './IconPicker.svelte';
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import { sectionName } from '../library/model';
  import type { Section } from '../library/model';
  import Icon from './Icon.svelte';
  let { item, sections }: { item: Section; sections: Section[] } = $props();
  let dialog: HTMLDialogElement;
  let mode = $state('');
  let name = $state('');
  let icon = $state('other');
  let location = $state('');
  let error = $state('');
  let busy = $state(false);
  function open() {
    mode = 'menu';
    name = item.name;
    icon = item.icon;
    location = item.parent_id ?? '';
    error = '';
    dialog.showModal();
  }
  function allowed(section: Section) {
    let candidate: Section | undefined = section;
    while (candidate) {
      if (candidate.id === item.id) return false;
      const ancestor: string | null = candidate.parent_id;
      candidate = sections.find(({ id }) => id === ancestor);
    }
    return true;
  }
  async function submit(command: Record<string, unknown>) {
    if (busy) return;
    busy = true;
    error = '';
    try { await change({ id: item.id, ...command }); dialog.close(); await invalidateAll(); }
    catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
</script>

<button class="icon-button context-trigger" aria-label={'Действия раздела «' + item.name + '»'} onclick={open}><Icon name="more" size={20} /></button>
<dialog class={mode === "name" ? "context-popup" : "context-sheet"} bind:this={dialog} aria-label={item.name}>
  <header><h2>{item.name}</h2><button class="quiet" onclick={() => dialog.close()}>Закрыть</button></header>
  {#if mode === 'menu'}
    <div class="context-options">
      <Connections object={{ kind: 'section', id: item.id }} text />
      <button disabled={busy} onclick={() => submit({ action: 'sectionPin', pinned: !item.pinned })}>{item.pinned ? 'Открепить' : 'Закрепить'}</button>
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
      {#if mode === 'name'}
        <label>Название<input required maxlength="80" bind:value={name} /></label>
      {:else if mode === 'icon'}
        <IconPicker bind:value={icon} />
      {:else}
        <label>Расположение<select bind:value={location}>
          <option value="">Главная</option>
          {#each sections.filter(allowed) as section (section.id)}<option value={section.id}>{sectionName(section, sections)}</option>{/each}
        </select></label>
      {/if}
      <button class="quiet strong" disabled={busy}>Сохранить</button>
    </form>
  {/if}
  {#if error}<p class="library-alert" role="alert">{error}</p>{/if}
</dialog>
