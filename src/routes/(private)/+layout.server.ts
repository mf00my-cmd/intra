import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, url }) => {
  // Re-run the server gate on navigation between private routes.
  void url.pathname;
  if (!locals.sessionDeadline) redirect(303, '/login');
  return { deadline: locals.sessionDeadline, serverTime: Date.now() };
};
