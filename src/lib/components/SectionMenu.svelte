<script lang="ts">
  import DeleteConfirmation from './DeleteConfirmation.svelte';
  import IconPicker from './IconPicker.svelte';
  import { page } from '$app/state';
  import { goto, invalidateAll } from '$app/navigation';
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
  let affected = $state<{ sections: number; notes: number }>();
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
  async function submit(command: Record<string, unknown>, catalog = false) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await change({ id: item.id, ...command });
      if (command.action === 'sectionOrder') {
        try { localStorage.setItem('intra-topic-sort', JSON.stringify({ mode: 'manual', descending: false })); } catch {}
        window.dispatchEvent(new Event('intra-topic-sort-changed'));
      }
      dialog.close();
      if (catalog && page.url.pathname === '/' + item.id) await goto('/' + (item.parent_id ?? 'notes'), { invalidateAll: true });
      else await invalidateAll();
    } catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }

  async function confirmDelete() {
    mode = 'delete';
    affected = undefined;
    error = '';
    try {
      const result = await fetch('/api/space?branch=' + encodeURIComponent(item.id));
      if (!result.ok) throw new Error('Не удалось посчитать содержимое ветки.');
      affected = await result.json();
    } catch (reason) { error = (reason as Error).message; }
  }

  function close() {
    dialog.close();
  }
</script>

<button class="icon-button context-trigger" aria-label={'Действия раздела «' + item.name + '»'} onclick={open}><Icon name="more" size={20} /></button>
<dialog class={mode === 'name' ? 'context-popup' : 'context-sheet'} bind:this={dialog} aria-label={item.name}
  oncancel={(event) => { if (mode === 'delete') { event.preventDefault(); close(); } }}>
  <header><h2>{item.name}</h2><button class="icon-button" aria-label="Закрыть" onclick={close}><Icon name="close" size={18} /></button></header>
  {#if mode === 'menu'}
    <div class="context-options">
      <button disabled={busy} onclick={() => submit({ action: 'sectionPin', pinned: !item.pinned })}><Icon name="pin" size={17} />{item.pinned ? 'Открепить' : 'Закрепить'}</button>
      <button onclick={() => mode = 'name'}><Icon name="edit" size={17} />Переименовать</button>
      <button disabled={busy} onclick={() => submit({ action: 'sectionOrder', direction: 'up' })}><Icon name="sort-direction" size={17} />Выше</button>
      <button disabled={busy} onclick={() => submit({ action: 'sectionOrder', direction: 'down' })}><span class="icon-down"><Icon name="sort-direction" size={17} /></span>Ниже</button>
      <button onclick={() => mode = 'move'}><Icon name="arrow" size={17} />Переместить</button>
      <button onclick={() => mode = 'icon'}><Icon name="layers" size={17} />Изменить иконку</button>
      <button disabled={busy} onclick={() => submit({ action: 'sectionHighlight', highlighted: !item.highlighted })}><Icon name="edit" size={17} />{item.highlighted ? 'Снять выделение' : 'Выделить'}</button>
      <button disabled={busy} onclick={() => submit({ action: 'sectionVisibility', visibility: 'hidden' }, true)}><Icon name="eyeOff" size={17} />Скрыть</button>
      <button class="danger-action" onclick={confirmDelete}><Icon name="trash" size={17} />Удалить</button>
    </div>
  {:else if mode === 'delete'}
    {#if affected}
      <DeleteConfirmation message={'Затрагиваются разделы (' + affected.sections + ') и записи (' + affected.notes + '). Ветку можно восстановить. Общие объекты остаются в связанных разделах.'}
        {busy} onconfirm={() => submit({ action: 'sectionVisibility', visibility: 'trash' }, true)} oncancel={close} />
    {:else if !error}<p role="status">Подсчёт объектов…</p>{/if}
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
