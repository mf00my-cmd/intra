import { fail, redirect } from '@sveltejs/kit';
import { authenticate, lifetime, sessionCookie } from '../../lib/server/auth';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
  if (locals.sessionDeadline) redirect(303, '/');
};

export const actions: Actions = {
  default: async ({ request, cookies, url }) => {
    const password = (await request.formData()).get('password');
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
