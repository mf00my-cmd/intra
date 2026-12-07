import { redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { sessionCookie, sessionDeadline } from './lib/server/auth';

import { db } from './lib/server/db';
import { startVector } from './lib/server/vector/engine';
import { startVoice } from './lib/server/vector/voice';
import { startPush } from './lib/server/push';

export const init: ServerInit = () => { db(); startPush(); startVector(); startVoice(); };

export const handle: Handle = async ({ event, resolve }) => {
  event.locals.sessionDeadline = sessionDeadline(event.cookies.get(sessionCookie));
  const privateRoute = event.route.id?.startsWith('/(private)') || /^\/(api|media)(\/|$)/.test(event.url.pathname);
  if (privateRoute && !event.locals.sessionDeadline) {
    if (event.cookies.get(sessionCookie)) event.cookies.delete(sessionCookie, { path: '/' });
    if (/^\/(api|media)(\/|$)/.test(event.url.pathname)) {
      return new Response('Требуется вход', { status: 401, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } });
    }
    redirect(303, '/login');
  }

  const response = await resolve(event);
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'same-origin');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};
