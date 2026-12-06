import { redirect } from '@sveltejs/kit';
import { endSession, sessionCookie } from '../../../lib/server/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ cookies, request, url }) => {
  if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
  endSession(cookies.get(sessionCookie));
  cookies.delete(sessionCookie, { path: '/' });
  redirect(303, '/login');
};
