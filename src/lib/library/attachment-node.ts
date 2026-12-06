import { Node } from '@tiptap/core';

function button(label: string, handler: () => void) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'quiet';
  element.textContent = label;
  element.addEventListener('click', handler);
  return element;
}

function photoViewer(url: string, label: string) {
  const dialog = document.createElement('dialog');
  dialog.className = 'photo-viewer';
  dialog.setAttribute('aria-label', label);
  const photo = document.createElement('img');
  photo.src = url;
  photo.alt = label;
  const surface = document.createElement('div');
  surface.className = 'photo-surface';
  surface.append(photo);
  const tools = document.createElement('div');
  tools.className = 'photo-tools';
  let zoom = 100;
  const resize = (change: number) => {
    zoom = Math.min(300, Math.max(100, zoom + change));
    photo.style.width = zoom + '%';
    photo.style.maxHeight = zoom === 100 ? '100%' : 'none';
  };
  tools.append(button('Уменьшить', () => resize(-50)), button('Увеличить', () => resize(50)),
    button('Закрыть', () => dialog.close()));
  dialog.append(tools, surface);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export const AttachmentNode = Node.create({
  name: 'attachment',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { id: { default: '' }, kind: { default: 'image' }, label: { default: '' } };
  },
  parseHTML() { return []; },
  renderHTML({ node }) {
    return ['figure', { 'data-attachment': node.attrs.id }];
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('figure');
      dom.className = 'note-asset';
      dom.contentEditable = 'false';
      const url = '/media/' + encodeURIComponent(node.attrs.id);
      const label = String(node.attrs.label || 'Вложение');
      let viewer: HTMLDialogElement | undefined;
      let videoObserver: IntersectionObserver | undefined;
      if (node.attrs.kind === 'video') {
        const video = document.createElement('video');
        video.preload = 'none';
        video.controls = true;
        video.playsInline = true;
        video.setAttribute('aria-label', label);
        const load = () => { video.src = url; videoObserver?.disconnect(); };
        if (typeof IntersectionObserver !== 'undefined') {
          videoObserver = new IntersectionObserver((records) => {
            if (records.some((record) => record.isIntersecting)) load();
          }, { rootMargin: '150px' });
          videoObserver.observe(video);
        } else load();
        dom.append(video);
      } else {
        const open = button('', () => { viewer = photoViewer(url, label); });
        open.setAttribute('aria-label', 'Открыть на весь экран · ' + label);
        open.className = 'note-photo';
        const image = document.createElement('img');
        image.loading = 'lazy';
        image.decoding = 'async';
        image.src = url;
        image.alt = label;
        open.append(image);
        dom.append(open);
      }

      const menu = document.createElement('details');
      menu.className = 'asset-menu';
      const summary = document.createElement('summary');
      summary.textContent = '⋯';
      summary.setAttribute('aria-label', 'Действия с вложением');
      menu.append(summary);
      const move = (offset: number) => {
        const position = getPos();
        if (position === undefined) return;
        const { state, view } = editor;
        const resolved = state.doc.resolve(position);
        const index = resolved.index();
        const neighbor = index + offset;
        if (neighbor < 0 || neighbor >= resolved.parent.childCount) return;
        const other = resolved.parent.child(neighbor);
        const a = offset < 0 ? position - other.nodeSize : position;
        view.dispatch(state.tr.replaceWith(a, a + other.nodeSize + node.nodeSize,
          offset < 0 ? [node, other] : [other, node]));
      };
      menu.append(button('Выше', () => move(-1)), button('Ниже', () => move(1)), button('Убрать вложение', () => {
        const position = getPos();
        if (position !== undefined) editor.commands.deleteRange({ from: position, to: position + node.nodeSize });
      }));
      dom.append(menu);
      return {
        dom,
        stopEvent: (event) => !(event.type.startsWith('drag')) &&
          event.target instanceof Element && Boolean(event.target.closest('button,video,details')),
        destroy() {
          videoObserver?.disconnect();
          if (viewer?.open) viewer.close();
        }
      };
    };
  }
});
