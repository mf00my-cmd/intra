<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import { dateLabel, entryPath, entryTitle, sectionName } from '../library/model';
  import type { EntrySummary, Section } from '../library/model';
  import EntryMenu from './EntryMenu.svelte';
  import Icon from './Icon.svelte';

  let { items, sections = [], editable = false, pinScope, manual = false, empty = 'Записей пока нет.' }: {
    items: EntrySummary[]; sections?: Section[]; editable?: boolean; pinScope?: string;
    manual?: boolean; empty?: string
  } = $props();
  let selecting = $state(false);
  let selected = $state<string[]>([]);
  let trashed = $state(false);
  let destination = $state('');
  let message = $state('');
  let busy = $state(false);

  async function submit(command: Record<string, unknown>, clear = false) {
    if (busy) return;
    busy = true;
    message = '';
    try {
      await change(command);
      if (command.state === 'trash') trashed = true;
      if (clear) { selected = []; selecting = false; }
      await invalidateAll();
    } catch (error) {
      message = (error as Error).message;
    } finally { busy = false; }
  }
</script>

{#if trashed}<div class="library-utilities trash-notice" role="status">Перемещено в корзину <a class="quiet" href="/trash">Открыть корзину</a></div>{/if}
{#if items.length}
  {#if editable}
    <details class="catalog-menu">
      <summary>Управление каталогом</summary>
      <button class="quiet" type="button" onclick={(event) => {
        selecting = !selecting;
        selected = [];
        event.currentTarget.closest('details')?.removeAttribute('open');
      }}>{selecting ? 'Снять выделение' : 'Выбрать записи'}</button>
    </details>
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
            <strong>{entryTitle(item)} {#if item.pin_scopes && item.pin_scopes !== "[]"}<span class="pin-mark" aria-label="Закреплено"><Icon name="pin" size={15} /></span>{/if}</strong>
            <small>{dateLabel(item.created_at)}{item.draft ? ' · Черновик' : ''}{item.state === 'archive' ? ' · Архив' : ''}</small>
            {#if item.preview}<span class="entry-preview">{item.preview}</span>{/if}
          </span>
        </a>
        {#if !selecting}<EntryMenu {item} {sections} {manual} {pinScope} afterState={async (state) => {
          if (state === 'trash' && item.state !== 'trash') trashed = true;
          await invalidateAll();
        }} />{/if}
      </li>
    {/each}
  </ul>
{:else}
  <p class="library-empty">{empty}</p>
{/if}
