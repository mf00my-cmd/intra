<script lang="ts">
  import { beforeNavigate, goto, invalidateAll } from '$app/navigation';
  import { onMount, tick, untrack } from 'svelte';
  import type { JSONContent } from '@tiptap/core';
  import type RichEditor from './RichEditor.svelte';
  import type { PageData } from '../../routes/(private)/entry/[id]/$types';
  import VoiceDiary from './VoiceDiary.svelte';
  import Icon from './Icon.svelte';
  import Connections from './Connections.svelte';
  import EntryMenu from './EntryMenu.svelte';
  import EntryList from './EntryList.svelte';
  import Pagination from './Pagination.svelte';
  import { change, SpaceError } from '../library/client';
  import { clearDraft, readDraft, sessionEnding, writeDraft } from '../library/drafts';
  import type { Draft } from '../library/drafts';
  import { dateLabel, entryPath, entryTitle, sectionPath } from '../library/model';

  let { data }: { data: PageData } = $props();
  let Rich = $state<typeof RichEditor>();
  let editorKey = $state(0);
  let title = $state(untrack(() => data.entry.title));
  let contents = $state.raw<JSONContent>(untrack(() => JSON.parse(data.entry.document)));
  let revision = $state(untrack(() => data.entry.revision));
  let editing = $state(untrack(() => data.edit && data.entry.state !== 'trash'));
  let savedEdit = $state(false);
  let isDraft = $state(untrack(() => Boolean(data.entry.draft)));
  let dirty = $state(false);
  let saving = $state(false);
  let uploading = $state(false);
  let voiceOpen=$state(false), voiceActive=$state(false), polishing=$state(false);
  let vectorMenu=$state<HTMLDialogElement>();
  let proposal=$state<{proposal:string;source:string[];corrected:string[];revision:number}>();
  let undoAi=$state<{version:number;revision:number;document:JSONContent}>();
  async function aiRequest<T>(action:string,extra:Record<string,unknown>={}) {
    const response=await fetch('/api/entry-ai',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action,entry:data.entry.id,revision,...extra})});
    const result=await response.json();
    if(!response.ok)throw new Error(result.message);
    return result as T;
  }
  async function previewPolish() {
    if(polishing || uploading || conflict)return;
    polishing=true;proposal=undefined;
    try {
      if(!(await save()) || dirty)return;
      const base=revision;
      const result=await aiRequest<{proposal:string;source:string[];corrected:string[]}>('preview');
      if(!dirty && base===revision)proposal={...result,revision:base};
      else message='Текст изменился во время правки. Запросите предложение заново.';
    } catch(reason){message=(reason as Error).message;}
    finally{polishing=false;}
  }
  async function acceptPolish() {
    if(!proposal || dirty || revision!==proposal.revision || polishing)return;
    polishing=true;
    try {
      const before=contents;
      const result=await aiRequest<{document:JSONContent;revision:number;edited:boolean;undo:number|null}>('apply',{proposal:proposal.proposal});
      revision=result.revision;savedEdit=result.edited;
      if(!dirty){contents=result.document;editorKey+=1;if(result.undo)undoAi={version:result.undo,revision:result.revision,document:before};}
      else {cacheDraft();message='Ваши изменения в редакторе сохранены локально поверх версии правки.';}
      proposal=undefined;status='Сохранено';
    } catch(reason){message=(reason as Error).message;}
    finally{polishing=false;}
  }
  async function undoPolish() {
    if(!undoAi || dirty || revision!==undoAi.revision || polishing)return;
    polishing=true;
    try {
      const result=await change<{revision:number;edited:boolean}>({action:'version',id:data.entry.id,revision,version:undoAi.version});
      revision=result.revision;savedEdit=result.edited;
      if(!dirty){contents=undoAi.document;editorKey+=1;}else cacheDraft();
      undoAi=undefined;status='Версия восстановлена';
    } catch(reason){message=(reason as Error).message;}
    finally{polishing=false;}
  }
  function insertVoice(text:string) {
    if(!text.trim())return;
    contents={...contents,content:[...(contents.content??[]),...text.split(/\n+/).filter(Boolean).map((line)=>({type:'paragraph',content:[{type:'text',text:line}]}))]};
    editorKey+=1;schedule();
  }
  let conflict = $state(false);
  let storageWarning = $state(false);
  let status = $state('');
  let message = $state('');
  let search = $state(untrack(() => data.find));
  let finding = $state(untrack(() => Boolean(data.find)));
  let compare = $state(false);
  let creatingCopy = $state(false);
  let timer: ReturnType<typeof setTimeout>;
  let readTimer: ReturnType<typeof setTimeout>;
  let localWrite = Promise.resolve();
  let pending: Promise<boolean> | undefined;
  let section = $derived(data.sections.find(({ id }) => id === data.from || (!data.from && id === data.entry.section_id))
    ?? data.sections.find(({ id }) => id === data.entry.section_id));
  let canonical = $derived(entryPath(data.entry.id));
  let back = $derived(data.entry.state === 'trash' ? '/trash' : data.entry.state === 'archive' ? '/archive' : section?.id === 'notes' ? '/root-notes' : section ? sectionPath(section) : '/');
  let menuEntry = $derived({ ...data.entry, pin_scopes: JSON.stringify(data.scopes) });
  function beginEdit() { editing = true; search = ''; finding = false; }
  async function afterState(state: string) {
    if (state === 'active') await invalidateAll();
    else await goto('/' + state, { invalidateAll: true });
  }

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
        const response = await change<{ revision: number; edited: boolean }>({
          action: 'save', id: data.entry.id, revision: draft.base, title: draft.title,
          document: draft.document, finish
        });
        revision = response.revision;
        savedEdit = response.edited;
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

  async function restoreVersion() {
    if (!data.version || saving) return;
    saving = true;
    message = '';
    try {
      const response = await change<{ revision: number; edited: boolean }>({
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
    if (voiceActive) {
      navigation.cancel();
      message='Завершите или отмените голосовую запись перед выходом.';
      return;
    }
    if (dirty || uploading) {
      if (navigation.willUnload || !window.confirm(uploading ? 'Загрузка ещё идёт. Отменить загрузку и выйти?' : 'Изменения ещё не сохранены. Покинуть редактор?')) navigation.cancel();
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
        if (data.find) {
          window.document.querySelector('.find-match')?.scrollIntoView({ block: 'center' });
          return;
        }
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
<div class="entry-screen" class:writing-entry={editing} class:reading-entry={!editing}>
  <header class="entry-top" aria-label="Навигация записи">
    <div class="entry-nav-side entry-nav-left">
      <a class="icon-button entry-back" href={back} aria-label={editing ? 'На шаг назад' : data.entry.state === 'archive' ? 'Архив' : data.entry.state === 'trash' ? 'Корзина' : section?.id === 'notes' ? 'Записи без темы' : section?.name ?? 'Главная'} title="На шаг назад"><Icon name="back" size={17} /></a>
    </div>
    <a class="entry-wordmark" href="/" aria-label="INTRA — главная">INTRA</a>
    <div class="entry-nav-side entry-nav-right">
      {#if editing && !conflict}<button class="entry-done" type="button" disabled={saving || uploading || polishing || voiceActive} onclick={finishEditing}>Готово</button>{/if}
    </div>
  </header>

  {#if editing}
    <label class="sr-only" for="entry-title">Заголовок записи</label>
    <input id="entry-title" class="entry-title-input" placeholder="Без заголовка" maxlength="180"
      bind:value={title} oninput={schedule} />
  {:else}
    <h1 class="note-title">{title.trim() || 'Без заголовка'}</h1>
  {/if}
  <div class="entry-meta">
    <time datetime={new Date(data.entry.created_at).toISOString()}>{dateLabel(data.entry.created_at, true)}</time>
    {#if editing}<span role="status">{status}</span>{:else if isDraft}<span>Черновик</span>{/if}
    {#if data.entry.state === 'archive'}<span>В архиве</span>{/if}
    {#if data.entry.state === 'trash'}<span>В корзине</span>{/if}
    {#if data.hasVersions || savedEdit}
      {#if editing}<span class="edit-marker">ред.</span>
      {:else}<a class="edit-marker" href={canonical + '?history=1'} aria-label="История версий">ред.</a>{/if}
    {/if}
  </div>
  {#if editing}
    {#if polishing}<p class="task-meta" role="status">Подготовка правки…</p>{/if}
    {#if proposal}<section class="library-block">
      <h2>Предложенная правка</h2>
      {#each proposal.corrected as paragraph,index}{#if paragraph!==proposal.source[index]}<p class="task-meta">Исходный текст</p><p class="vector-summary">{proposal.source[index]}</p><p class="task-meta">После правки</p><p class="vector-summary">{paragraph}</p>{/if}{/each}
      <div class="library-utilities"><button class="quiet" onclick={acceptPolish} disabled={polishing || dirty || revision!==proposal.revision}>Применить</button>
      <button class="quiet" onclick={()=>proposal=undefined}>Оставить исходный текст</button></div>
    </section>{/if}
    {#if undoAi && !dirty && revision===undoAi.revision}<button class="quiet" disabled={polishing} onclick={undoPolish}>Отменить правку ИИ</button>{/if}
    {#if voiceOpen}<VoiceDiary entry={data.entry.id} draftKey={data.draftKey} onActivity={(active)=>voiceActive=active} onInsert={insertVoice}/>{/if}
    {#if conflict}<button class="quiet strong" disabled={creatingCopy} onclick={saveCopy}>Сохранить копию черновика</button>
    {:else if message && dirty}<button class="quiet" type="button" disabled={saving} onclick={() => save()}>Повторить сохранение</button>{/if}
    {#if storageWarning && dirty}<p class="library-alert">В этом браузере локальная копия недоступна. Оставьте страницу открытой до сохранения.</p>{/if}
  {:else}
    <div class="library-utilities editing-actions">
      {#if data.entry.state !== 'trash'}<button class="quiet" onclick={beginEdit}><Icon name="edit" size={17} />Редактировать</button>{/if}
      {#if data.entry.state !== 'trash'}<Connections object={{ kind: 'entry', id: data.entry.id }} />{/if}
      {#if data.entry.state === 'active'}<EntryMenu item={menuEntry} sections={data.sections} direct="pin" />{/if}
      {#if data.entry.state !== 'active'}<EntryMenu item={menuEntry} sections={data.sections} direct="restore" {afterState} />{/if}
      {#if data.history}<a class="quiet" href={canonical}>Закрыть историю</a>{/if}
    </div>
    {#if status}<p role="status">{status}</p>{/if}
  {/if}
  {#if message}<p class="library-alert" role="alert">{message}</p>{/if}

  {#if data.history && !editing}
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
              {#if Rich}<Rich document={JSON.parse(data.version.document)} readSearch={search} />{/if}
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
    {#if !editing && finding}
      <div class="entry-find search-bar">
        <input type="search" aria-label="Поиск в записи" placeholder="Найти в записи" bind:value={search} />
        <button class="quiet" onclick={() => { finding = false; search = ''; }}>Закрыть поиск</button>
      </div>
    {/if}
    {#if Rich}
      {#key editorKey}<Rich document={contents} {editing} onChange={editing ? changeDocument : undefined}
        entryId={data.entry.id} readSearch={search} onUploading={(pending) => uploading = pending}
        onVoice={() => voiceOpen=!voiceOpen} {voiceActive} onVector={() => vectorMenu?.showModal()} />{/key}
    {/if}
    {#if !editing && data.linkedTopics.length}
      <section class="library-block">
        <h2>Связанные темы</h2>
        <ul class="entry-list">{#each data.linkedTopics as topic (topic.id)}
          <li><a class="entry-link" href={'/' + topic.id}>{topic.name}</a></li>
        {/each}</ul>
      </section>
    {/if}
    {#if !editing && data.related.length}
      <section class="library-block"><h2>Связанные записи</h2><EntryList items={data.related} sections={data.sections} /></section>
    {/if}
  {/if}
  {#if !editing}
    <div class="entry-context-actions">
      <EntryMenu item={menuEntry} sections={data.sections} onedit={beginEdit} onfind={() => finding = true} {afterState} />
    </div>
  {/if}
</div>

{#if editing && !conflict}
  <dialog class="context-sheet vector-command-sheet" aria-label="Что сделать?" bind:this={vectorMenu}
    onclick={(event)=>{if(event.target===vectorMenu)vectorMenu?.close();}}>
    <div class="vector-command-content">
      <div class="vector-command-handle" aria-hidden="true"></div>
      <header><h2>Что сделать?</h2><button type="button" class="icon-button" aria-label="Закрыть" onclick={()=>vectorMenu?.close()}><Icon name="close" size={19}/></button></header>
      <div class="vector-command-input">
        <input type="text" aria-label="Поручение Вектору" placeholder="Поручение Вектору..." disabled />
        <button type="button" aria-label="Отправить поручение" disabled><Icon name="arrow" size={20}/></button>
      </div>
      <div class="vector-command-actions">
        <button type="button" disabled={polishing || uploading || voiceActive} onclick={()=>{vectorMenu?.close();void previewPolish();}}>Улучшить текст</button>
        {#each ['Выделить главное','Структурировать','Сформировать задачи','Проанализировать'] as label}
          <button type="button" disabled>{label}</button>
        {/each}
      </div>
      <p class="vector-command-note">Остальные действия пока недоступны.</p>
    </div>
  </dialog>
{/if}

<style>
.entry-top {display:flex;flex-flow:row nowrap;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;height:72px;min-height:72px;width:100%;border-bottom:1px solid var(--line);margin:0 0 20px;padding:0;}
.entry-nav-side {display:flex;flex:1 1 0;min-width:0;align-items:center;height:48px;}
.entry-nav-left {justify-content:flex-start;}
.entry-nav-right {justify-content:flex-end;}
.entry-wordmark {display:flex;flex:0 0 auto;align-items:center;justify-content:center;height:48px;color:#fff;font-size:24px;font-weight:750;letter-spacing:0;line-height:1;white-space:nowrap;text-decoration:none;}
.entry-back {flex:0 0 48px;width:48px;height:48px;}
.entry-done {display:flex;align-items:center;justify-content:center;flex:0 0 auto;min-height:48px;margin:0;padding:0 8px;color:#E7DCC6;background:none;border:0;font:inherit;font-size:.9rem;font-weight:600;white-space:nowrap;}
.entry-done:disabled {opacity:.5;}
.reading-entry {padding-bottom:64px;}
.entry-context-actions {position:fixed;right:max(16px,calc((100vw - 860px) / 2));bottom:max(12px,env(safe-area-inset-bottom));z-index:5;}
.entry-context-actions :global(.context-trigger) {width:48px;height:48px;border:1px solid #252525;border-radius:50%;background:#0b0b0b;color:#ddd;}

.vector-command-sheet {margin:auto auto 0;padding:0;width:min(100%,520px);max-width:100%;max-height:min(78dvh,470px);border:1px solid #292929;border-bottom:0;border-radius:24px 24px 0 0;background:#101010;box-sizing:border-box;}
.vector-command-sheet::backdrop {background:rgb(0 0 0 / .78);}
.vector-command-content {padding:12px 20px max(20px,env(safe-area-inset-bottom));}
.vector-command-handle {width:32px;height:3px;background:#666;border-radius:999px;margin:0 auto 8px;}
.vector-command-content header {display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;}
.vector-command-content h2 {font-size:1.35rem;color:#fff;font-weight:650;}
.vector-command-content header button {width:48px;height:48px;border:0;background:none;}
.vector-command-input {display:flex;align-items:center;gap:8px;border:1px solid #303030;border-radius:24px;min-height:48px;padding:0 6px 0 14px;}
.vector-command-input input {width:100%;min-width:0;border:0;background:none;padding:0;color:#888;}
.vector-command-input input::placeholder {color:#888;opacity:1;}
.vector-command-input button {flex:0 0 48px;height:48px;background:none;border:0;color:#777;}
.vector-command-actions {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:16px;}
.vector-command-actions button {min-height:48px;padding:8px 12px;border:1px solid #383838;border-radius:999px;background:transparent;color:#E7DCC6;font:inherit;font-size:.85rem;line-height:1.2;white-space:normal;}
.vector-command-actions button:not(:disabled) {background:#E7DCC6;color:#17140f;border-color:#E7DCC6;}
.vector-command-actions button:disabled {color:#888;opacity:1;border-color:#303030;}
.vector-command-note {color:#999;font-size:.75rem;margin:12px 0 0;}
</style>
