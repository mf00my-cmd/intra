import { AttachmentNode } from './attachment-node';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import Highlight from '@tiptap/extension-highlight';

export const entryLinkPattern = /^\/entry\/([a-f0-9-]{36})$/;

export function safeLink(value: string) {
  if (entryLinkPattern.test(value)) return true;
  try {
    const url = new URL(value);
    return ['https:', 'http:', 'mailto:'].includes(url.protocol);
  } catch {
    return false;
  }
}

export const editorExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: safeLink },
    codeBlock: false
  }),
  TableKit, TaskList, TaskItem.configure({
    nested: true,
    a11y: { checkboxLabel: (node, checked) => (checked ? 'Выполнено' : 'Отметить') + ': ' + (node.textContent || 'Пункт списка') }
  }),
  Details.configure({
    persist: true, openWithoutDelay: true,
    renderToggleButton: ({ element, isOpen }) => {
      element.setAttribute('aria-label', isOpen ? 'Свернуть блок' : 'Развернуть блок');
      element.setAttribute('aria-expanded', String(isOpen));
    }
  }),
  DetailsContent, DetailsSummary, Highlight, AttachmentNode
];
