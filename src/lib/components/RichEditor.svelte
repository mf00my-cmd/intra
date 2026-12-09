<script lang="ts">
  import Attachments from './Attachments.svelte';
  import Icon from './Icon.svelte';
  import { onMount } from 'svelte';
  import { Editor } from '@tiptap/core';
  import type { JSONContent } from '@tiptap/core';
  import { editorExtensions, safeLink } from '../library/editor';
  import { entryPath, entryTitle } from '../library/model';
  import type { EntrySummary } from '../library/model';

  let { document, editing = false, onChange, entryId = '', readSearch = '', onUploading, onVoice, voiceActive = false, onVector }: {
    document: JSONContent; editing?: boolean; onChange?: (document: JSONContent) => void; entryId?: string; readSearch?: string; onUploading?: (pending: boolean) => void; onVoice?:()=>void; voiceActive?:boolean; onVector?:()=>void;
  } = $props();

  let host: HTMLDivElement;
  let editor = $state.raw<Editor>();
  let toolbar = $state(false);
  let blank = $state(false);
  let composing = $state(false);
  let frame = 0;
  let viewportFrame = 0;
  let keyboardGap = $state(0);
  let toolsHeight = $state(60);
  let toolsBar = $state<HTMLDivElement>();
  let linkPanel = $state(false);
  let href = $state('');
  let query = $state('');
  let results = $state<EntrySummary[]>([]);
  let linkMessage = $state('');
  let tick = $state(0);
  let outlines = $state<{ pos: number; level: number; label: string }[]>([]);
  let marker = $state(0);
  let matchElements: HTMLElement[] = [];
  let matches = $state(0);

  function refreshOutline(instance: Editor) {
    const output: typeof outlines = [];
    instance.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading' && node.textContent.trim()) {
        output.push({ pos, level: node.attrs.level, label: node.textContent });
      }
    });
    outlines = output;
  }

  function syncHint() {
    const doc = editor?.state.doc;
    blank = Boolean(doc && doc.childCount === 1 && doc.firstChild?.type.name === 'paragraph'
      && !doc.firstChild.content.size && !host.textContent);
  }

  onMount(() => {
    const instance = new Editor({
      element: host, extensions: editorExtensions, content: document, editable: editing,
      editorProps: { attributes: { 'aria-label': 'Текст записи', role: 'textbox', 'aria-multiline': 'true' } },
      onCreate: ({ editor }) => refreshOutline(editor),
      onUpdate: ({ editor }) => {
        refreshOutline(editor);
        onChange?.(editor.getJSON());
      },
      onTransaction: () => { tick++; syncHint(); }
    });
    editor = instance;
    syncHint();
    const resync = () => {
      syncHint();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(syncHint);
    };
    const start = () => { composing = true; };
    const end = () => { composing = false; resync(); };
    const viewport = window.visualViewport;
    const keepCaretVisible = () => {
      cancelAnimationFrame(viewportFrame);
      viewportFrame = requestAnimationFrame(() => {
        keyboardGap = viewport && viewport.scale === 1 ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
        if (!editing || !viewport || !instance.isFocused || viewport.height >= window.innerHeight - 80) return;
        const selection = window.getSelection();
        if (!selection?.rangeCount || !host.contains(selection.anchorNode)) return;
        const caret = selection.getRangeAt(0).getBoundingClientRect();
        const bottom = viewport.offsetTop + viewport.height - toolsHeight - 18;
        if (caret.bottom > bottom) window.scrollBy(0, caret.bottom - bottom);
      });
    };
    host.addEventListener('input', resync);
    host.addEventListener('compositionstart', start);
    host.addEventListener('compositionend', end);
    viewport?.addEventListener('resize', keepCaretVisible);
    viewport?.addEventListener('scroll', keepCaretVisible);
    keepCaretVisible();
    return () => {
      host.removeEventListener('input', resync);
      host.removeEventListener('compositionstart', start);
      host.removeEventListener('compositionend', end);
      viewport?.removeEventListener('resize', keepCaretVisible);
      viewport?.removeEventListener('scroll', keepCaretVisible);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(viewportFrame);
      instance.destroy();
    };
  });

  $effect(() => { editor?.setEditable(editing, false); });
  $effect(() => {
    if (!toolsBar) return;
    const node=toolsBar;
    const observer=new ResizeObserver(()=>{toolsHeight=node.getBoundingClientRect().height;});
    observer.observe(node);
    return ()=>observer.disconnect();
  });

  $effect(() => {
    const instance = editor;
    if (instance && JSON.stringify(instance.getJSON()) !== JSON.stringify(document) && !editing) {
      instance.commands.setContent(document, { emitUpdate: false });
      refreshOutline(instance);
    }
  });

  $effect(() => {
    if (!editor || editing) { matches = 0; return; }
    tick;
    const search = readSearch.trim().toLocaleLowerCase('ru').slice(0, 120);
    const blocks = host.querySelectorAll<HTMLElement>('p,h1,h2,h3,summary');
    matchElements = [];
    for (const element of blocks) {
      const match = Boolean(search) && (element.textContent ?? '').toLocaleLowerCase('ru').includes(search);
      element.classList.toggle('find-match', match);
      if (match) matchElements.push(element);
    }
    marker = 0;
    matches = matchElements.length;
  });

  function reveal(element: HTMLElement) {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
      if (parent.matches('[data-type=details]:not(.is-open)')) {
        parent.querySelector<HTMLButtonElement>(':scope > button')?.click();
      }
    }
  }

  function nextMatch() {
    const element = matchElements[marker];
    if (!element) return;
    reveal(element);
    element.scrollIntoView({ block: 'center' });
    marker = (marker + 1) % matchElements.length;
  }

  function goHeading(position: number) {
    const element = editor?.view.nodeDOM(position);
    if (!(element instanceof HTMLElement)) return;
    reveal(element);
    element.scrollIntoView({ block: 'start' });
  }

  function format(id: string) {
    if (!editor) return;
    const chain = editor.chain().focus();
    switch (id) {
      case 'bold': chain.toggleBold().run(); break;
      case 'italic': chain.toggleItalic().run(); break;
      case 'underline': chain.toggleUnderline().run(); break;
      case 'highlight': chain.toggleHighlight().run(); break;
      case 'h1': chain.toggleHeading({ level: 1 }).run(); break;
      case 'h2': chain.toggleHeading({ level: 2 }).run(); break;
      case 'h3': chain.toggleHeading({ level: 3 }).run(); break;
      case 'bulletList': chain.toggleBulletList().run(); break;
      case 'orderedList': chain.toggleOrderedList().run(); break;
      case 'taskList': chain.toggleTaskList().run(); break;
      case 'blockquote': chain.toggleBlockquote().run(); break;
      case 'rule': chain.setHorizontalRule().run(); break;
      case 'details': chain.setDetails().run(); break;
      case 'table': chain.insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run(); break;
      case 'row': chain.addRowAfter().run(); break;
      case 'col': chain.addColumnAfter().run(); break;
      case 'removeRow': chain.deleteRow().run(); break;
      case 'removeCol': chain.deleteColumn().run(); break;
      case 'removeTable': chain.deleteTable().run(); break;
      case 'undo': chain.undo().run(); break;
      case 'redo': chain.redo().run(); break;
    }
  }

  function moveBlock(offset: number) {
    if (!editor) return;
    const { state, view } = editor;
    const from = state.selection.$from.index(0);
    const to = from + offset;
    const doc = state.doc;
    if (to < 0 || to >= doc.childCount) return;
    const first = Math.min(from, to);
    let pos = 0;
    for (let index = 0; index < first; index++) pos += doc.child(index).nodeSize;
    const a = doc.child(first);
    const b = doc.child(first + 1);
    view.dispatch(state.tr.replaceWith(pos, pos + a.nodeSize + b.nodeSize, [b, a]));
    editor.commands.setTextSelection(pos + (offset > 0 ? b.nodeSize : 0) + 1);
    view.focus();
  }

  function setLink(value: string) {
    if (!editor || !safeLink(value)) { linkMessage = 'Укажите ссылку https://, http:// или mailto:.'; return; }
    const label = results.find((result) => entryPath(result.id) === value);
    if (editor.state.selection.empty && !editor.isActive('link')) {
      editor.chain().focus().insertContent({
        type: 'text', text: label ? entryTitle(label) : value,
        marks: [{ type: 'link', attrs: { href: value, target: value.startsWith('/') ? null : '_blank' } }]
      }).run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href: value, target: value.startsWith('/') ? null : '_blank' }).run();
    }
    linkPanel = false;
  }

  async function findEntries(event: SubmitEvent) {
    event.preventDefault();
    linkMessage = '';
    try {
      const response = await fetch('/api/space?q=' + encodeURIComponent(query));
      if (!response.ok) throw new Error();
      const data: { items: EntrySummary[] } = await response.json();
      results = data.items.filter((item) => item.id !== entryId);
      if (!results.length) linkMessage = 'Записи не найдены.';
    } catch { linkMessage = 'Не удалось найти записи.'; }
  }

  const actions = [
    ['bold','Жирный','Ж'],['italic','Курсив','К'],['underline','Подчеркнуть','Ч'],
    ['highlight','Выделить','▣'],['h1','Заголовок 1','H1'],['h2','Заголовок 2','H2'],['h3','Заголовок 3','H3'],
    ['bulletList','Маркированный список','•'],['orderedList','Нумерованный список','1.'],
    ['taskList','Чек-лист','✓'],['blockquote','Цитата','❞'],['rule','Разделительная линия','―'],
    ['details','Сворачиваемый блок','▾'],['table','Таблица','▦'],['undo','Отменить','↶'],['redo','Повторить','↷']
  ];

  function active(id: string) {
    tick;
    return id.startsWith('h') && id.length === 2 ? editor?.isActive('heading', { level: Number(id[1]) })
      : editor?.isActive(id);
  }

</script>

{#if editing}
  <div class="editor-tools editor-dock" bind:this={toolsBar} style:--keyboard-gap={keyboardGap + 'px'}>
    <Attachments onPending={onUploading} {onVoice} {voiceActive} insert={(asset) => {
      editor?.chain().focus().insertContent([asset, { type: 'paragraph' }]).run();
    }} />
    {#if onVoice}<button type="button" class="icon-button editor-mic" aria-label="Голосовой дневник" aria-pressed={voiceActive} onclick={onVoice}><Icon name="microphone" size={23}/></button>{/if}
    {#if onVector}<button type="button" class="editor-vector" aria-label="Вектор" onclick={onVector}><Icon name="vector" size={44}/></button>{/if}
    <button class="icon-button editor-format" type="button" aria-label="Форматирование" aria-expanded={toolbar}
      onclick={() => { toolbar = !toolbar; if (!toolbar) linkPanel = false; }}><span aria-hidden="true">Aa</span></button>
    {#if toolbar}
      <div class="editor-buttons" role="group" aria-label="Инструменты редактора">
        {#each actions as [id, label, caption]}
          <button type="button" class="quiet" title={label} aria-label={label} aria-pressed={Boolean(active(id))}
            onmousedown={(event) => event.preventDefault()} onclick={() => format(id)}>{caption}</button>
        {/each}
        <button class="quiet" type="button" aria-label="Ссылка" onclick={() => { linkPanel = !linkPanel; href = editor?.getAttributes('link').href ?? ''; }}><Icon name="link" size={17} /></button>
        <button type="button" class="quiet" onmousedown={(event) => event.preventDefault()} onclick={() => moveBlock(-1)} aria-label="Блок выше">↑</button>
        <button type="button" class="quiet" onmousedown={(event) => event.preventDefault()} onclick={() => moveBlock(1)} aria-label="Блок ниже">↓</button>
        {#if active('table')}
          {#each [['row','Строка +'],['col','Столбец +'],['removeRow','Строка −'],['removeCol','Столбец −'],['removeTable','Удалить таблицу']] as [id, label]}
            <button type="button" class="quiet" onmousedown={(event) => event.preventDefault()} onclick={() => format(id)}>{label}</button>
          {/each}
        {/if}
      </div>
    {/if}
    {#if linkPanel}
      <div class="editor-link-panel">
        <form class="search-bar" onsubmit={(event) => { event.preventDefault(); setLink(href.trim()); }}>
          <input type="text" aria-label="Адрес ссылки" placeholder="https://…" bind:value={href} />
          <button class="quiet strong">Вставить ссылку</button>
          <button class="quiet" type="button" onclick={() => { editor?.chain().focus().unsetLink().run(); linkPanel = false; }}>Убрать</button>
        </form>
        <form class="search-bar" onsubmit={findEntries}>
          <input type="search" aria-label="Найти запись для ссылки" placeholder="Запись INTRA" bind:value={query} />
          <button class="quiet">Найти запись</button>
        </form>
        {#if linkMessage}<p role="status">{linkMessage}</p>{/if}
        {#each results as result (result.id)}
          <button type="button" class="quiet" onclick={() => setLink(entryPath(result.id))}>{entryTitle(result)}</button>
        {/each}
      </div>
    {/if}
  </div>
{/if}

{#if outlines.length >= 2}
  <details class="outline">
    <summary>Оглавление</summary>
    <ul>{#each outlines as item (item.pos)}
      <li style:--heading-level={item.level}><button class="quiet" type="button" onclick={() => goHeading(item.pos)}>{item.label}</button></li>
    {/each}</ul>
  </details>
{/if}
{#if !editing && readSearch.trim()}
  <div class="library-utilities" aria-live="polite">
    <span>{matches ? 'Совпадения в блоках: ' + matches : 'Совпадений нет.'}</span>
    {#if matches}<button class="quiet" type="button" onclick={nextMatch}>Следующее</button>{/if}
  </div>
{/if}
<div class="editor-surface" style:padding-bottom={editing ? toolsHeight + 20 + 'px' : undefined}>
  {#if editing && blank && !composing}<span class="editor-hint" aria-hidden="true">Начните писать…</span>{/if}
  <div class="rich-content" class:editing bind:this={host}></div>
</div>

<style>
.editor-tools {gap:12px;align-items:center;}
.editor-tools.editor-dock {position:fixed;top:auto;z-index:12;max-height:min(32dvh,240px);overflow:auto;left:50%;transform:translateX(-50%);bottom:var(--keyboard-gap,0px);width:min(100%,860px);box-sizing:border-box;display:flex;flex-wrap:wrap;padding:6px 20px max(6px,env(safe-area-inset-bottom));background:#000;border-top:1px solid #252525;margin:0;}
.editor-dock :global(.editor-buttons), .editor-dock :global(.editor-link-panel) {width:100%;max-height:28dvh;overflow:auto;}
.editor-vector {margin-left:auto;display:grid;place-items:center;width:48px;height:48px;padding:0;border:0;background:transparent;color:#BAA578;--vector-sigil-background:#000;}
.editor-dock :global(.attachment-trigger),.editor-mic,.editor-format {width:48px;height:48px;border:0;background:transparent;}
.editor-mic[aria-pressed=true]{color:#BAA578;}
.editor-format {font-size:15px;color:#888;order:-1;}
</style>
