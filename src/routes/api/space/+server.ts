import { enqueueAfterSave } from '../../../lib/server/vector/engine';
import { branchSize } from '../../../lib/server/section-lifecycle';
import { getSection } from '../../../lib/server/library';
import { KnowledgeError } from '../../../lib/server/knowledge-objects';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { AttachmentError } from '../../../lib/server/attachments';
import { ConnectionError, connectionsFor, searchConnectionObjects } from '../../../lib/server/connections';
import { catalog, commandSchema, LibraryError, linkedTopics, manualNotes, mutate, objectRef } from '../../../lib/server/library';

export const POST: RequestHandler = async ({ request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ message: 'Запрос отклонён.' }, { status: 403 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return json({ message: 'Неверный формат запроса.' }, { status: 415 });
  }
  const reader = request.body?.getReader();
  if (!reader) return json({ message: 'Пустой запрос.' }, { status: 400 });
  const decoder = new TextDecoder();
  let payload = '';
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 9_000_000) {
        await reader.cancel();
        return json({ message: 'Запись слишком большая.' }, { status: 413 });
      }
      payload += decoder.decode(part.value, { stream: true });
    }
  } catch { return json({ message: 'Запрос не получен.' }, { status: 400 }); }
  let raw: unknown;
  try { raw = JSON.parse(payload + decoder.decode()); } catch { /* Invalid document. */ }
  const command = commandSchema.safeParse(raw);
  if (!command.success) return json({ message: 'Проверьте параметры операции.' }, { status: 422 });
  try {
    const result = mutate(command.data);
    if (command.data.action === 'save' && 'revision' in result && result.revision !== command.data.revision) {
      // The note transaction has already committed.
      try { enqueueAfterSave(command.data.id); }
      catch { console.error('INTRA: не удалось добавить автоматический анализ.'); }
    }
    return json(result);
  } catch (error) {
    if (error instanceof KnowledgeError || error instanceof LibraryError || error instanceof ConnectionError || error instanceof AttachmentError) return json({ message: error.message }, { status: error.status });
    return json({ message: 'Не удалось сохранить изменения. Повторите попытку.' }, { status: 500 });
  }
};

export const GET: RequestHandler = ({ url }) => {
  const branch = url.searchParams.get('branch');
  if (branch) return getSection(branch) ? json(branchSize(branch)) : json({ message: 'Раздел не найден.' }, { status: 404 });
  if (url.searchParams.has('object')) {
    const source = objectRef.safeParse({ id: url.searchParams.get('object'), kind: url.searchParams.get('kind') });
    if (!source.success) return json({ message: 'Неизвестный объект.' }, { status: 422 });
    const query = url.searchParams.get('q')?.trim().slice(0, 180);
    return json({ edges: connectionsFor(source.data), items: query ? searchConnectionObjects(source.data, query) : [] });
  }
  const entry = url.searchParams.get('links');
  if (entry && /^[a-z0-9-]{1,48}$/.test(entry)) return json({ topics: linkedTopics(entry), notes: manualNotes(entry) });
  const query = (url.searchParams.get('q') ?? '').trim().slice(0, 180);
  return json({ items: catalog({ query, state: 'searchable', page: 1, sort: 'relevance' }).items });
};
