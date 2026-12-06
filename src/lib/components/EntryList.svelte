<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import { dateLabel, entryPath, entryTitle, sectionName } from '../library/model';
  import type { EntrySummary, Section } from '../library/model';
  import Icon from './Icon.svelte';

  let { items, sections = [], editable = false, pinScope, manual = false, empty = 'Записей пока нет.' }: {
    items: EntrySummary[]; sections?: Section[]; editable?: boolean; pinScope?: string;
    manual?: boolean; empty?: string
  } = $props();
  let selecting = $state(false);
  let selected = $state<string[]>([]);
  let destination = $state('');
  let message = $state('');
  let busy = $state(false);

  async function submit(command: Record<string, unknown>, clear = false) {
    if (busy) return;
    busy = true;
    message = '';
    try {
      await change(command);
      if (clear) { selected = []; selecting = false; }
      await invalidateAll();
    } catch (error) {
      message = (error as Error).message;
    } finally { busy = false; }
  }
</script>

{#if items.length}
  {#if editable}
    <div class="library-utilities">
      <button class="quiet" type="button" onclick={() => { selecting = !selecting; selected = []; }}>
        {selecting ? 'Снять выделение' : 'Выбрать записи'}
      </button>
    </div>
    {#if selecting}
      <div class="library-filter">
        <span aria-live="polite">Выбрано {selected.length}</span>
        <label class="sr-only" for="list-dest">Раздел назначения</label>
        <select id="list-dest" bind:value={destination}>
          <option value="">Раздел назначения</option>
          {#each sections as section (section.id)}<option value={section.id}>{sectionName(section, sections)}</option>{/each}
        </select>
        <button class="quiet" disabled={busy || !selected.length || !destination}
          onclick={() => submit({ action: 'move', ids: selected, section: destination }, true)}>Переместить</button>
        <button class="quiet" disabled={busy || !selected.length}
          onclick={() => submit({ action: 'state', ids: selected, state: 'archive' }, true)}>В архив</button>
        <button class="quiet" disabled={busy || !selected.length}
          onclick={() => submit({ action: 'state', ids: selected, state: 'trash' }, true)}>В корзину</button>
      </div>
    {/if}
  {/if}
  {#if message}<p class="library-alert" role="alert">{message}</p>{/if}
  <ul class="entry-list">
    {#each items as item (item.id)}
      <li>
        {#if selecting}<input type="checkbox" aria-label={'Выбрать «' + entryTitle(item) + '»'} value={item.id} bind:group={selected} />{/if}
        <a href={entryPath(item.id)} class="entry-link">
          <span>
            <strong>{entryTitle(item)}</strong>
            <small>{dateLabel(item.created_at)}{item.draft ? ' · Черновик' : ''}{item.state === 'archive' ? ' · Архив' : ''}</small>
            {#if item.preview}<span class="entry-preview">{item.preview}</span>{/if}
          </span>
          {#if !manual && pinScope === undefined}<Icon name="chevron" size={16} />{/if}
        </a>
        {#if manual || pinScope !== undefined}
          <details class="row-menu">
            <summary aria-label={'Порядок «' + entryTitle(item) + '»'}>⋯</summary>
            <div class="row-popover">
              {#each [['up','Выше'],['down','Ниже']] as [direction, label]}
                <button class="quiet" disabled={busy} onclick={() => submit(pinScope === undefined
                  ? { action: 'entryOrder', id: item.id, direction }
                  : { action: 'pinOrder', id: item.id, scope: pinScope, direction })}>{label}</button>
              {/each}
              {#if pinScope !== undefined}
                <button class="quiet" disabled={busy} onclick={() => submit({ action: 'pin', id: item.id, scope: pinScope, pinned: false })}>Открепить</button>
              {/if}
            </div>
          </details>
        {/if}
      </li>
    {/each}
  </ul>
{:else}
  <p class="library-empty">{empty}</p>
{/if}
