import { json } from '@sveltejs/kit';
import { changePush, pushCommand, pushPublicKey } from '../../../lib/server/push';
import type { RequestHandler } from './$types';
export const GET:RequestHandler = () => json({publicKey:pushPublicKey()});
export const POST:RequestHandler = async ({request,url}) => {
  if (request.headers.get('origin') !== url.origin) return json({message:'Запрос отклонён.'},{status:403});
  const length = Number(request.headers.get('content-length'));
  if (!Number.isSafeInteger(length) || length < 1 || length > 4096) return json({message:'Неверный размер запроса.'},{status:413});
  const body = await request.text();
  if (body.length > 4096) return json({message:'Запрос слишком большой.'},{status:413});
  try {
    const parsed = pushCommand.safeParse(JSON.parse(body));
    if (parsed.success) return json(changePush(parsed.data));
  } catch { /* malformed input */ }
  return json({message:'Поставщик уведомлений или параметры не поддерживаются.'},{status:422});
};
