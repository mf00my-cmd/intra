<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import { entryPath, entryTitle, sectionName } from '../library/model';
  import type { EntrySummary, Section } from '../library/model';
  import Icon from './Icon.svelte';
  let { item, sections, manual = false, pinScope, direct = undefined, onedit, onfind, afterState }: {
    item: EntrySummary; sections: Section[]; manual?: boolean; pinScope?: string; direct?: 'pin' | 'restore';
    onedit?: () => void; onfind?: () => void; afterState?: (state: string) => Promise<void>;
  } = $props();
  let dialog: HTMLDialogElement;
  let mode = $state('menu');
  let error = $state('');
  let busy = $state(false);
  let picked = $state<string[]>([]);
  let destination = $state('');
  let current = $derived(sections.find((section) => section.id === item.section_id));
  let parent = $derived.by(() => {
    let candidate = sections.find((section) => section.id === current?.parent_id);
    for (let depth = 0; candidate?.parent_id && candidate.parent_id !== 'notes' && depth < sections.length; depth++) {
      const ancestor = sections.find((section) => section.id === candidate?.parent_id);
      if (!ancestor) break;
      candidate = ancestor;
    }
    return candidate;
  });
  let original = $derived(JSON.parse(item.pin_scopes ?? '[]') as string[]);
  let levels = $derived([
    { id: '', label: 'Главная страница' },
    ...(parent ? [{ id: parent.id, label: 'Родительский раздел · ' + parent.name }] : []),
    ...(current ? [{ id: current.id, label: (parent ? 'Текущий подраздел · ' : 'Текущий раздел · ') + current.name }] : []),
    ...sections.filter((section) => original.includes(section.id) && section.id !== current?.id && section.id !== parent?.id)
      .map((section) => ({ id: section.id, label: sectionName(section, sections) }))
  ]);
  function open(view: string) {
    mode = view;
    error = '';
    picked = [...original];
    destination = '';
    dialog.showModal();
  }
  async function submit(command: Record<string, unknown>, state?: string) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await change({ id: item.id, ...command });
      dialog.close();
      if (state && afterState) await afterState(state);
      else await invalidateAll();
    } catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
  function savePins() {
    const changes = levels.filter(({ id }) => original.includes(id) !== picked.includes(id))
      .map(({ id: scope }) => ({ scope, pinned: picked.includes(scope) }));
    if (changes.length) void submit({ action: 'pinSet', changes });
    else dialog.close();
  }
</script>

{#if direct === 'restore'}
  <button class="quiet strong" onclick={() => open('restore')}>Восстановить</button>
{:else if direct === 'pin' && item.state === 'active'}
  <button class="quiet" type="button" onclick={() => open('pin')}><Icon name="pin" size={17} />{original.length ? 'Закреплено' : 'Закрепить'}</button>
{:else}
  <button class="icon-button context-trigger" type="button" aria-label={'Действия «' + entryTitle(item) + '»'} onclick={() => open('menu')}><Icon name="more" size={20} /></button>
{/if}
<dialog class="context-sheet entry-action-sheet" bind:this={dialog} aria-label={'Действия с записью «' + entryTitle(item) + '»'}>
  <header><h2>{mode === 'pin' ? 'Где закрепить' : mode === 'move' ? 'Куда переместить' : mode === 'trash' ? 'Удалить запись?' : entryTitle(item)}</h2>
    <button class="quiet" type="button" onclick={() => dialog.close()}>Закрыть</button></header>
  {#if mode === 'pin'}
    <div class="context-options">{#each levels as level (level.id)}
      <label><input type="checkbox" value={level.id} bind:group={picked} />{level.label}</label>
    {/each}</div>
    <button class="quiet strong" type="button" disabled={busy} onclick={savePins}>Сохранить закрепление</button>
  {:else if mode === 'move' || mode === 'restore'}
    <label class="stack-form">Раздел назначения
      <select bind:value={destination}>
        <option value="">{mode === 'restore' ? 'Исходный раздел' : 'Выберите раздел'}</option>
        {#each sections as section (section.id)}<option value={section.id}>{sectionName(section, sections)}</option>{/each}
      </select>
    </label>
    <button class="quiet strong" type="button" disabled={busy || (mode === 'move' && !destination)}
      onclick={() => mode === 'move' ? submit({ action: 'move', ids: [item.id], section: destination }) :
      submit({ action: 'state', ids: [item.id], state: 'active', section: destination || undefined }, 'active')}>{mode === 'move' ? 'Переместить' : 'Восстановить'}</button>
  {:else if mode === 'trash'}
    <p>Запись переместится в корзину. Оттуда её можно восстановить.</p>
    <button class="quiet strong" disabled={busy} onclick={() => submit({ action: 'state', ids: [item.id], state: 'trash' }, 'trash')}>В корзину</button>
  {:else if mode === 'erase'}
    <p>Запись и её версии будут удалены без возможности восстановления.</p>
    <button class="quiet strong" disabled={busy} onclick={() => submit({ action: 'erase', confirm: true }, 'trash')}>Подтвердить удаление</button>
  {:else}
    <div class="context-options">
      {#if item.state === 'active'}
        <button onclick={() => mode = 'pin'}>{original.length ? 'Изменить закрепление' : 'Закрепить'}</button>
        {#if sections.some(section=>section.id!==item.section_id)}<button onclick={() => mode = 'move'}>Переместить</button>{/if}
      {:else}<button onclick={() => mode = 'restore'}>Восстановить</button>{/if}
      {#if item.state !== 'trash'}
        {#if onedit}<button onclick={() => { dialog.close(); onedit?.(); }}>Редактировать</button>
        {:else}<a href={entryPath(item.id) + '?edit=1'}>Редактировать</a>{/if}
      {/if}
      {#if onfind}<button onclick={() => { dialog.close(); onfind?.(); }}>Поиск в записи</button>{/if}
      {#if manual || pinScope !== undefined}
        <details><summary>Изменить порядок</summary>
          {#each [['up','Выше'],['down','Ниже']] as [direction, label]}
            <button disabled={busy} onclick={() => submit(pinScope === undefined
              ? { action: 'entryOrder', direction } : { action: 'pinOrder', scope: pinScope, direction })}>{label}</button>
          {/each}
        </details>
      {/if}
      {#if item.state !== 'trash'}<a href={entryPath(item.id)+'?history=1'}>История</a>{/if}
      {#if item.state === 'active'}<button disabled={busy} onclick={() => submit({ action: 'state', ids: [item.id], state: 'archive' }, 'archive')}>Отправить в архив</button>{/if}
      {#if item.state !== 'trash'}
        <button disabled={busy} onclick={() => mode = 'trash'}>Удалить</button>
      {:else}<button onclick={() => mode = 'erase'}>Удалить навсегда</button>{/if}
    </div>
  {/if}
  {#if error}<p role="alert" class="library-alert">{error}</p>{/if}
</dialog>
<style>
.entry-action-sheet {margin:auto auto 0;width:min(100%,520px);max-width:100%;border:1px solid #252525;border-bottom:0;border-radius:24px 24px 0 0;padding:16px 20px max(20px,env(safe-area-inset-bottom));}
.entry-action-sheet .context-options :is(button,a) {min-height:48px;background:transparent;border:0;text-align:left;}
</style>
