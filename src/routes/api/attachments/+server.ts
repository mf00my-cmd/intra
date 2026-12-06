import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { AttachmentError, listAttachments, uploadAttachment } from '../../../lib/server/attachments';

export const POST: RequestHandler = async ({ request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ message: 'Запрос отклонён.' }, { status: 403 });
  if (request.headers.get('content-type') !== 'application/octet-stream') {
    return json({ message: 'Неверный формат загрузки.' }, { status: 415 });
  }
  try {
    return json(await uploadAttachment(request, url.searchParams.get('library') === '1'), { status: 201 });
  } catch (error) {
    if (error instanceof AttachmentError) return json({ message: error.message }, { status: error.status });
    return json({ message: 'Загрузка не завершена. Повторите попытку.' }, { status: 500 });
  }
};

export const GET: RequestHandler = ({ url }) => {
  const page = Math.max(1, Math.min(100000, Math.floor(Number(url.searchParams.get('p')) || 1)));
  return json(listAttachments(undefined, page));
};
