import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { objectRef } from '../../../lib/server/library';
import { contextLimits } from '../../../lib/server/knowledge-limits';
import { extractContext, readNeighborPage, readContentPage, readVersionPage } from '../../../lib/server/knowledge-context';
import { readEvents } from '../../../lib/server/knowledge-events';
import { KnowledgeError } from '../../../lib/server/knowledge-objects';
import { changeSource, listSources } from '../../../lib/server/knowledge-sources';
import type { RequestHandler } from './$types';

const optionsSchema = z.object({
  depth: z.coerce.number().int().min(0).max(contextLimits.depth).default(Math.min(2, contextLimits.depth)),
  limit: z.coerce.number().int().min(1).max(contextLimits.objects).default(Math.min(12, contextLimits.objects)),
  archive: z.enum(['0','1']).default('0'),
  view: z.enum(['context','sources','events','neighbors','content','versions']).default('context'),
  version: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  before: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1)
});
const sourceSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('attach'), object: objectRef, version: z.number().int().positive().optional(),
    title: z.string().trim().min(1).max(300),
    url: z.string().trim().max(2048).url().refine((value) => /^https?:\/\//i.test(value)).optional(),
    citation: z.string().trim().min(1).max(1500).optional() }),
  z.object({ action: z.literal('detach'), object: objectRef, source: z.uuid() })
]);
const invalid = () => json({ message: 'Проверьте параметры запроса.' }, { status: 422 });

function responseError(error: unknown) {
  if (error instanceof KnowledgeError) return json({ message: error.message }, { status: error.status });
  throw error;
}

export const GET: RequestHandler = ({ url }) => {
  const params = url.searchParams;
  const root = objectRef.safeParse({ kind: params.get('kind'), id: params.get('id') });
  const options = optionsSchema.safeParse(Object.fromEntries(params));
  if (!root.success || !options.success) return invalid();
  try {
    if (options.data.view === 'sources') return json(listSources(root.data, options.data.page, options.data.archive === '1'));
    if (options.data.view === 'events') return json(readEvents(root.data, options.data.archive === '1', 20, options.data.before));
    if (options.data.view === 'neighbors') return json(readNeighborPage(root.data, options.data.archive === '1', options.data.page));
    if (options.data.view === 'content') return json(readContentPage(root.data, options.data.archive === '1', options.data.page, options.data.version));
    if (options.data.view === 'versions') return json(readVersionPage(root.data, options.data.archive === '1', options.data.before));
    return json(extractContext(root.data, { ...options.data, includeArchive: options.data.archive === '1' }));
  } catch (error) { return responseError(error); }
};

export const POST: RequestHandler = async ({ request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ message: 'Запрос отклонён.' }, { status: 403 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return json({ message: 'Неверный формат запроса.' }, { status: 415 });
  }
  const reader = request.body?.getReader();
  if (!reader) return invalid();
  const decoder = new TextDecoder();
  let payload = '';
  let bytes = 0;
  let raw: unknown;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 16_384) {
        await reader.cancel();
        return json({ message: 'Запрос слишком большой.' }, { status: 413 });
      }
      payload += decoder.decode(part.value, { stream: true });
    }
    raw = JSON.parse(payload + decoder.decode());
  } catch { return invalid(); }
  const command = sourceSchema.safeParse(raw);
  if (!command.success) return invalid();
  const data = command.data;
  if (data.action === 'attach' && !data.url && !data.citation) return invalid();
  try {
    return json(data.action === 'attach' ? changeSource(data.object, data) : changeSource(data.object, { remove: data.source }),
      { status: data.action === 'attach' ? 201 : 200 });
  } catch (error) { return responseError(error); }
};
