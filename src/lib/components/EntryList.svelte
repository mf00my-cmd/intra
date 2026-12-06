<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import { dateLabel, entryPath, entryTitle, sectionName } from '../library/model';
  import type { EntrySummary, Section } from '../library/model';
  import EntryMenu from './EntryMenu.svelte';
  import Icon from './Icon.svelte';

  let { items, sections = [], editable = false, pinScope, catalogScope, manual = false, showPreview = false, query = '', empty = 'Записей пока нет.' }: {
    items: EntrySummary[]; sections?: Section[]; editable?: boolean; pinScope?: string; catalogScope?: string;
    manual?: boolean; showPreview?: boolean; query?: string; empty?: string
  } = $props();
  function notePath(id: string) {
    const params = new URLSearchParams();
    if (catalogScope) params.set('from', catalogScope);
    if (query) params.set('find', query);
    return entryPath(id) + (params.size ? '?' + params.toString() : '');
  }
  let selecting = $state(false);
  let selected = $state<string[]>([]);
  let trashed = $state<string[]>([]);
  let destination = $state('');
  let message = $state('');
  let busy = $state(false);

  async function submit(command: Record<string, unknown>, clear = false) {
    if (busy) return;
    busy = true;
    message = '';
    try {
      await change(command);
      if (command.state === 'trash') trashed = command.ids as string[];
      if (command.state === 'active') trashed = [];
      if (clear) { selected = []; selecting = false; }
      await invalidateAll();
    } catch (error) {
      message = (error as Error).message;
    } finally { busy = false; }
  }
</script>

{#if trashed.length}<div class="library-utilities trash-notice" role="status">Перемещено в корзину <button class="quiet" disabled={busy} onclick={() => submit({ action: 'state', ids: trashed, state: 'active' })}>Отменить</button> <a class="quiet" href="/trash">Открыть корзину</a></div>{/if}
{#if items.length}
  {#if editable}
    <details class="catalog-menu">
      <summary class="icon-button" aria-label="Действия с записями" title="Действия с записями"><Icon name="more" size={20} /></summary>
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
        <a href={notePath(item.id)} class="entry-link">
          <span>
            <strong>{entryTitle(item)} {#if item.pin_scopes && item.pin_scopes !== "[]"}<span class="pin-mark" aria-label="Закреплено"><Icon name="pin" size={15} /></span>{/if}{#if item.linked}<span class="pin-mark" title="Есть связи"><Icon name="link" size={13} /></span>{/if}</strong>
            <small>{dateLabel(item.created_at)}{item.version_at ? ' · ред.' : ''}{item.draft ? ' · Черновик' : ''}{item.state === 'archive' ? ' · Архив' : ''}</small>
            {#if item.preview && showPreview}<span class="entry-preview">{item.preview}</span>{/if}
          </span>
        </a>
        {#if !selecting}<EntryMenu {item} {sections} manual={manual && (!catalogScope || item.section_id === catalogScope)}
          pinScope={pinScope ?? (catalogScope && JSON.parse(item.pin_scopes ?? '[]').includes(catalogScope) ? catalogScope : undefined)} afterState={async (state) => {
          if (state === 'trash' && item.state !== 'trash') trashed = [item.id];
          await invalidateAll();
        }} />{/if}
      </li>
    {/each}
  </ul>
{:else}
  <p class="library-empty">{empty}</p>
{/if}
