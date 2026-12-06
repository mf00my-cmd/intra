<script lang="ts">
  import { beforeNavigate, goto, invalidateAll } from '$app/navigation';
  import { onMount, tick, untrack } from 'svelte';
  import type { JSONContent } from '@tiptap/core';
  import type RichEditor from './RichEditor.svelte';
  import type { PageData } from '../../routes/(private)/entry/[id]/$types';
  import Icon from './Icon.svelte';
  import EntryList from './EntryList.svelte';
  import Pagination from './Pagination.svelte';
  import { change, SpaceError } from '../library/client';
  import { clearDraft, readDraft, sessionEnding, writeDraft } from '../library/drafts';
  import type { Draft } from '../library/drafts';
  import { dateLabel, entryPath, entryTitle, sectionName, sectionPath } from '../library/model';

  let { data }: { data: PageData } = $props();
  let Rich = $state<typeof RichEditor>();
  let editorKey = $state(0);
  let title = $state(untrack(() => data.entry.title));
  let contents = $state.raw<JSONContent>(untrack(() => JSON.parse(data.entry.document)));
  let revision = $state(untrack(() => data.entry.revision));
  let editing = $state(untrack(() => data.edit && data.entry.state !== 'trash'));
  let isDraft = $state(untrack(() => Boolean(data.entry.draft)));
  let dirty = $state(false);
  let saving = $state(false);
  let conflict = $state(false);
  let storageWarning = $state(false);
  let status = $state('');
  let message = $state('');
  let focus = $state(false);
  let tools = $state(false);
  let confirmErase = $state(false);
  let search = $state('');
  let destination = $state('');
  let pin = $state('');
  let compare = $state(false);
  let creatingCopy = $state(false);
  let timer: ReturnType<typeof setTimeout>;
  let readTimer: ReturnType<typeof setTimeout>;
  let localWrite = Promise.resolve();
  let pending: Promise<boolean> | undefined;
  let section = $derived(data.sections.find(({ id }) => id === data.entry.section_id));
  let canonical = $derived(entryPath(data.entry.id));
  let back = $derived(data.entry.state === 'trash' ? '/trash' : data.entry.state === 'archive' ? '/archive' : section ? sectionPath(section) : '/');
  let activeScopes = $derived([
    { id: '', label: 'Главная' },
    ...data.sections.map((item) => ({ id: item.id, label: sectionName(item, data.sections) }))
  ]);

  function snapshot(): Draft {
    return { title, document: contents, base: revision };
  }

  function cacheDraft() {
    const draft = snapshot();
    const id = data.entry.id;
    const key = data.draftKey;
    localWrite = localWrite.then(async () => {
      try { await writeDraft(id, key, draft); storageWarning = false; }
      catch { storageWarning = true; }
    });
  }

  function schedule() {
    dirty = true;
    message = '';
    status = 'Сохраняется…';
    cacheDraft();
    clearTimeout(timer);
    timer = setTimeout(() => { void save(); }, 750);
  }

  function changeDocument(document: JSONContent) {
    contents = document;
    schedule();
  }

  async function save(finish = false): Promise<boolean> {
    clearTimeout(timer);
    if (conflict) return false;
    if (pending) {
      const current = await pending;
      if (!current) return false;
      return save(finish);
    }
    if (!dirty && !finish) return true;
    const draft = snapshot();
    saving = true;
    message = '';
    status = 'Сохраняется…';
    pending = (async () => {
      try {
        const response = await change<{ revision: number }>({
          action: 'save', id: data.entry.id, revision: draft.base, title: draft.title,
          document: draft.document, finish
        });
        revision = response.revision;
        if (finish) isDraft = false;
        const same = draft.title === title && draft.document === contents;
        if (same) {
          dirty = false;
          const previousWrite = localWrite;
          await previousWrite;
          if (!dirty && previousWrite === localWrite) clearDraft(data.entry.id);
          status = dirty ? 'Сохраняется…' : 'Сохранено';
        } else {
          status = 'Сохраняется…';
          cacheDraft();
          clearTimeout(timer);
          timer = setTimeout(() => { void save(); }, 250);
        }
        return true;
      } catch (reason) {
        conflict = reason instanceof SpaceError && reason.status === 409;
        if (conflict) status = 'Конфликт версий';
        else status = 'Не сохранено';
        message = (reason as Error).message;
        return false;
      } finally {
        saving = false;
        pending = undefined;
      }
    })();
    return pending;
  }

  async function finishEditing() {
    if (!(await save(isDraft))) return;
    if (dirty && !(await save())) return;
    if (dirty) return;
    editing = false;
    focus = false;
    if (data.edit) await goto(canonical, { replaceState: true, invalidateAll: true });
    else await invalidateAll();
  }

  async function saveCopy() {
    if (creatingCopy) return;
    creatingCopy = true;
    try {
      const draft = snapshot();
      const entry = await change<{ id: string }>({
        action: 'create', section: data.entry.section_id, copy: { title: draft.title, document: draft.document }
      });
      clearDraft(data.entry.id);
      dirty = false;
      await goto(entryPath(entry.id) + '?edit=1', { invalidateAll: true });
    } catch (reason) { message = (reason as Error).message; }
    finally { creatingCopy = false; }
  }

  async function run(command: Record<string, unknown>, destinationUrl?: string) {
    if (saving) return;
    saving = true;
    message = '';
    try {
      await change({ id: data.entry.id, ...command });
      if (destinationUrl) await goto(destinationUrl, { invalidateAll: true });
      else await invalidateAll();
    } catch (reason) { message = (reason as Error).message; }
    finally { saving = false; }
  }

  async function restoreVersion() {
    if (!data.version || saving) return;
    saving = true;
    message = '';
    try {
      const response = await change<{ revision: number }>({
        action: 'version', id: data.entry.id, revision, version: data.version.id
      });
      revision = response.revision;
      title = data.version.title;
      contents = JSON.parse(data.version.document);
      editorKey++;
      await goto(canonical + '?history=1', { invalidateAll: true });
      status = 'Версия восстановлена.';
    } catch (reason) { message = (reason as Error).message; }
    finally { saving = false; }
  }

  function reportView(position: number, keepalive = false) {
    if (!editing && !data.history && data.entry.state !== 'trash') {
      void change({ action: 'view', id: data.entry.id, position }, keepalive)
        .catch(() => undefined);
    }
  }

  beforeNavigate((navigation) => {
    if (sessionEnding() || navigation.to?.url.pathname === canonical) return;
    if (dirty) {
      if (navigation.willUnload || !window.confirm('Изменения ещё не сохранены. Покинуть редактор?')) navigation.cancel();
    } else {
      clearTimeout(readTimer);
      reportView(Math.round(window.scrollY), true);
    }
  });

  onMount(() => {
    let mounted = true;
    const open = async () => {
      try {
        if (data.entry.state !== 'trash') {
          const draft = await readDraft(data.entry.id, data.draftKey);
          if (!mounted) return;
          if (draft) {
            title = draft.title;
            contents = draft.document;
            editing = true;
            dirty = true;
            conflict = draft.base !== revision;
            status = conflict ? 'Конфликт версий' : 'Черновик восстановлен.';
            if (!conflict) timer = setTimeout(() => { void save(); }, 650);
          }
        }
      } catch { storageWarning = true; }
      const result = await import('./RichEditor.svelte');
      if (!mounted) return;
      Rich = result.default;
      await tick();
      requestAnimationFrame(() => {
        if (!mounted || editing || data.history) return;
        window.scrollTo(0, data.entry.read_position);
        reportView(data.entry.read_position);
      });
    };
    void open();
    const remember = () => {
      clearTimeout(readTimer);
      if (!editing && !data.history) {
        readTimer = setTimeout(() => reportView(Math.round(window.scrollY)), 650);
      }
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => {
      mounted = false;
      window.removeEventListener('scroll', remember);
      clearTimeout(timer);
      clearTimeout(readTimer);
    };
  });

  $effect(() => {
    data.version?.id;
    compare = false;
  });
</script>

<svelte:head><title>INTRA · {entryTitle(data.entry)}</title></svelte:head>
<div class="entry-screen" class:focus-entry={focus}>
  <div class="library-utilities entry-top">
    {#if !focus}<a class="back" href={back}><Icon name="back" size={19} />{data.entry.state === 'archive' ? 'Архив' : data.entry.state === 'trash' ? 'Корзина' : section?.name ?? 'Главная'}</a>{/if}
    <button class="quiet" type="button" aria-pressed={focus} onclick={() => focus = !focus}>
      {focus ? 'Выйти из концентрации' : 'Концентрация'}
    </button>
  </div>

  {#if editing}
    <label class="sr-only" for="entry-title">Заголовок записи</label>
    <input id="entry-title" class="entry-title-input" placeholder="Без заголовка" maxlength="180"
      bind:value={title} oninput={schedule} />
  {:else}
    <h1 class="note-title">{title.trim() || 'Без заголовка'}</h1>
  {/if}
  {#if !focus}
    <div class="entry-meta">
      <time datetime={new Date(data.entry.created_at).toISOString()}>{dateLabel(data.entry.created_at, true)}</time>
      {#if isDraft}<span>Черновик</span>{/if}
      {#if data.entry.state === 'archive'}<span>В архиве</span>{/if}
      {#if data.entry.state === 'trash'}<span>В корзине</span>{/if}
      {#if data.hasVersions && !editing}<a href={canonical + '?history=1'} aria-label="История версий">ред.</a>{/if}
    </div>
  {/if}

  {#if editing}
    <div class="library-utilities editing-actions">
      <span role="status">{status}</span>
      {#if conflict}
        <button class="quiet strong" disabled={creatingCopy} onclick={saveCopy}>Сохранить копию черновика</button>
      {:else}
        {#if message && dirty}<button class="quiet" type="button" disabled={saving} onclick={() => save()}>Повторить сохранение</button>{/if}
        <button class="quiet strong" type="button" disabled={saving} onclick={finishEditing}>
          {isDraft ? 'Готово' : 'Закончить правку'}
        </button>
      {/if}
    </div>
    {#if storageWarning && dirty}<p class="library-alert">В этом браузере локальная копия недоступна. Оставьте страницу открытой до сохранения.</p>{/if}
  {:else if !focus}
    <div class="library-utilities editing-actions">
      {#if data.entry.state !== 'trash'}
        <button class="quiet strong" onclick={() => { editing = true; search = ''; }}>Редактировать</button>
      {/if}
      <button class="quiet" aria-expanded={tools} onclick={() => tools = !tools}>Действия</button>
      {#if data.history}<a class="quiet" href={canonical}>Закрыть историю</a>{/if}
    </div>
    {#if status}<p role="status">{status}</p>{/if}
    {#if tools}
      <div class="entry-actions">
        {#if data.entry.state === 'active'}
          <div class="library-filter">
            <label for="pin-to">Закрепление</label>
            <select id="pin-to" bind:value={pin}>
              {#each activeScopes as scope (scope.id)}<option value={scope.id}>{scope.label}</option>{/each}
            </select>
            <button type="button" class="quiet" disabled={saving}
              onclick={() => run({ action: 'pin', scope: pin, pinned: !data.scopes.includes(pin) })}>
              {data.scopes.includes(pin) ? 'Открепить' : 'Закрепить'}
            </button>
          </div>
        {/if}
        <div class="library-filter">
          <label for="entry-dest">Раздел назначения</label>
          <select id="entry-dest" bind:value={destination}>
            <option value="">{data.entry.state === 'active' ? 'Выберите раздел' : 'Исходный раздел'}</option>
            {#each data.sections as item (item.id)}<option value={item.id}>{sectionName(item, data.sections)}</option>{/each}
          </select>
          {#if data.entry.state === 'active'}
            <button type="button" class="quiet" disabled={saving || !destination}
              onclick={() => run({ action: 'move', ids: [data.entry.id], section: destination })}>Переместить</button>
          {:else}
            <button type="button" class="quiet strong" disabled={saving}
              onclick={() => run({ action: 'state', ids: [data.entry.id], state: 'active', section: destination || undefined })}>Восстановить</button>
          {/if}
        </div>
        <div class="library-utilities">
          {#if data.entry.state === 'active'}
            <button class="quiet" disabled={saving} onclick={() => run({ action: 'state', ids: [data.entry.id], state: 'archive' }, '/archive')}>В архив</button>
          {/if}
          {#if data.entry.state !== 'trash'}
            <button class="quiet" disabled={saving} onclick={() => run({ action: 'state', ids: [data.entry.id], state: 'trash' }, '/trash')}>В корзину</button>
          {:else}
            <button class="quiet" onclick={() => confirmErase = !confirmErase}>Удалить навсегда</button>
          {/if}
        </div>
        {#if confirmErase}
          <div class="confirm-box">
            <p>Запись, её версии и связи будут удалены без возможности восстановления.</p>
            <button class="quiet strong" disabled={saving} onclick={() => run({ action: 'erase', confirm: true }, '/trash')}>Подтвердить окончательное удаление</button>
          </div>
        {/if}
      </div>
    {/if}
  {/if}
  {#if message}<p class="library-alert" role="alert">{message}</p>{/if}

  {#if data.history && !editing && !focus}
    <section class="library-block history-block">
      <h2>История версий</h2>
      <ul class="entry-list">{#each data.versions.items as item (item.id)}
        <li><a class="entry-link" aria-current={data.version?.id === item.id ? 'page' : undefined}
          href={canonical + '?history=1&hp=' + data.historyPage + '&version=' + item.id}>
          <span><strong>{item.title.trim() || 'Без заголовка'}</strong><small>{dateLabel(item.saved_at, true)}</small></span>
          <Icon name="chevron" size={16} />
        </a></li>
      {/each}</ul>
      <Pagination current={data.historyPage} more={data.versions.more} parameter="hp" />
      {#if data.version}
        <div class="library-utilities">
          <button type="button" class="quiet" aria-pressed={compare} onclick={() => compare = !compare}>{compare ? 'Закрыть сравнение' : 'Сравнить с текущей'}</button>
          {#if data.entry.state !== 'trash'}
            <button type="button" class="quiet strong" disabled={saving} onclick={restoreVersion}>Восстановить версию</button>
          {/if}
        </div>
        <div class="version-comparison" class:side-by-side={compare}>
          <article>
            <h3>{data.version.title.trim() || 'Без заголовка'}</h3>
            <small>{dateLabel(data.version.saved_at, true)}</small>
            {#key data.version.id}
              {#if Rich}<Rich document={JSON.parse(data.version.document)} />{/if}
            {/key}
          </article>
          {#if compare}
            <article><h3>{entryTitle(data.entry)}</h3><small>Текущая версия</small>
              {#if Rich}<Rich document={contents} />{/if}
            </article>
          {/if}
        </div>
      {/if}
    </section>
  {:else}
    {#if !editing && !focus}
      <details class="entry-find"><summary>Поиск в записи</summary>
        <input type="search" aria-label="Поиск в записи" placeholder="Введите слово или фразу" bind:value={search} />
      </details>
    {/if}
    {#if Rich}
      {#key editorKey}<Rich document={contents} {editing} onChange={editing ? changeDocument : undefined}
        entryId={data.entry.id} readSearch={search} />{/key}
    {/if}
    {#if !focus && !editing && data.related.length}
      <section class="library-block"><h2>Связанные записи</h2><EntryList items={data.related} /></section>
    {/if}
  {/if}
</div>
