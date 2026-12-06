import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { catalog, commandSchema, LibraryError, mutate } from '../../../lib/server/library';

export const POST: RequestHandler = async ({ request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ message: 'Запрос отклонён.' }, { status: 403 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return json({ message: 'Неверный формат запроса.' }, { status: 415 });
  }
  const command = commandSchema.safeParse(await request.json().catch(() => undefined));
  if (!command.success) return json({ message: 'Проверьте параметры операции.' }, { status: 422 });
  try {
    return json(mutate(command.data));
  } catch (error) {
    if (error instanceof LibraryError) return json({ message: error.message }, { status: error.status });
    return json({ message: 'Не удалось сохранить изменения. Повторите попытку.' }, { status: 500 });
  }
};

export const GET: RequestHandler = ({ url }) => {
  const query = (url.searchParams.get('q') ?? '').trim().slice(0, 180);
  return json({ items: catalog({ query, state: 'searchable', page: 1, sort: 'relevance' }).items });
};
