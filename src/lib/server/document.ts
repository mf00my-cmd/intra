import { getSchema } from '@tiptap/core';
import { z } from 'zod';
import { assetId } from './attachments';
import { editorExtensions, entryLinkPattern, safeLink } from '../library/editor';

const schema = getSchema(editorExtensions);
const mark = z.strictObject({
  type: z.string().max(40),
  attrs: z.record(z.string(), z.unknown()).optional()
});
const nodeSchema = z.strictObject({
  type: z.string().max(40), attrs: z.record(z.string(), z.unknown()).optional(),
  marks: z.array(mark).max(10).optional(), text: z.string().max(260_000).optional(),
  content: z.array(z.unknown()).optional()
});
type DocumentNode = {
  type: string;
  attrs?: Record<string, unknown>;
  marks?: z.infer<typeof mark>[];
  text?: string;
  content?: DocumentNode[];
};

function normalize(raw: unknown, depth: number, budget: { left: number }): DocumentNode {
  if (depth > 40) throw new Error('Слишком сложная структура записи.');
  const node = nodeSchema.parse(raw);
  if (node.type !== 'attachment' && !(node.type === 'paragraph' && !node.content?.length) && --budget.left < 0) {
    throw new Error('Слишком сложная структура записи.');
  }
  if (!schema.nodes[node.type]) throw new Error('Неизвестный тип блока.');
  const attrs = node.attrs ?? {};
  const safeAttrs: Record<string, unknown> = {};
  if (node.type === 'attachment') {
    safeAttrs.id = z.string().regex(assetId).parse(attrs.id);
    safeAttrs.kind = z.enum(['image','video']).parse(attrs.kind);
    safeAttrs.label = z.string().max(120).parse(attrs.label);
  }
  if (node.type === 'heading') safeAttrs.level = attrs.level === 2 || attrs.level === 3 ? attrs.level : 1;
  if (node.type === 'taskItem') safeAttrs.checked = attrs.checked === true;
  if (node.type === 'details') safeAttrs.open = attrs.open === true;
  if (node.type === 'orderedList') safeAttrs.start = z.number().int().min(1).max(10000).catch(1).parse(attrs.start);
  if (node.type === 'tableCell' || node.type === 'tableHeader') {
    for (const key of ['colspan', 'rowspan']) {
      safeAttrs[key] = z.number().int().min(1).max(30).catch(1).parse(attrs[key]);
    }
  }
  const marks = node.marks?.map((item) => {
    if (!schema.marks[item.type]) throw new Error('Неизвестное форматирование.');
    if (item.type !== 'link') return { type: item.type };
    const href = z.string().max(2048).parse(item.attrs?.href);
    if (!safeLink(href)) throw new Error('Недопустимый адрес ссылки.');
    return { type: 'link', attrs: { href, target: href.startsWith('/') ? null : '_blank', rel: 'noopener noreferrer' } };
  });
  return {
    type: node.type, ...(Object.keys(safeAttrs).length ? { attrs: safeAttrs } : {}),
    ...(marks?.length ? { marks } : {}), ...(node.text !== undefined ? { text: node.text } : {}),
    ...(node.content ? { content: node.content.map((child) => normalize(child, depth + 1, budget)) } : {})
  };
}

export function prepareDocument(raw: unknown) {
  const clean = normalize(raw, 0, { left: 6000 });
  if (clean.type !== 'doc') throw new Error('Некорректный документ.');
  const node = schema.nodeFromJSON(clean);
  node.check();
  const links = new Set<string>();
  const attachments = new Map<string, string>();
  node.descendants((child) => {
    if (child.type.name === 'attachment') {
      const previous = attachments.get(child.attrs.id);
      if (previous && previous !== child.attrs.kind) throw new Error('Неверный формат вложения.');
      attachments.set(child.attrs.id, child.attrs.kind);
    }
    for (const mark of child.marks) {
      const match = mark.type.name === 'link' && entryLinkPattern.exec(mark.attrs.href);
      if (match) links.add(match[1]);
    }
  });
  const document = JSON.stringify(node.toJSON());
  if (Buffer.byteLength(document) > 8_000_000) throw new Error('Запись слишком большая.');
  return { document, plain: node.textBetween(0, node.content.size, '\n'), links, attachments };
}
