import { fail, redirect } from '@sveltejs/kit';
import { authenticate, lifetime, sessionCookie } from '../../lib/server/auth';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
  if (locals.sessionDeadline) redirect(303, '/');
};

export const actions: Actions = {
  default: async ({ request, cookies, url }) => {
    let size = 0;
    const body = request.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > 16384) controller.error(new Error('Form exceeds limit'));
        else controller.enqueue(chunk);
      }
    }));
    const contentType = request.headers.get('content-type') ?? '';
    const fields = await new Response(body, { headers: { 'content-type': contentType } }).formData().catch(() => undefined);
    const password = fields?.get('password');
    if (typeof password !== 'string' || !password || Buffer.byteLength(password) > 1024) {
      return fail(400, { message: 'Введите пароль владельца.' });
    }
    const result = authenticate(password);
    if (result.status === 429) return fail(429, { message: 'Слишком много попыток. Попробуйте через 15 минут.' });
    if (result.status === 503) return fail(503, { message: 'Доступ ещё не настроен владельцем сервера.' });
    if (result.status === 401) return fail(401, { message: 'Неверный пароль.' });
    cookies.set(sessionCookie, result.token, {
      path: '/', httpOnly: true, sameSite: 'strict', secure: url.protocol === 'https:', maxAge: lifetime / 1000
    });
    redirect(303, '/');
  }
};
