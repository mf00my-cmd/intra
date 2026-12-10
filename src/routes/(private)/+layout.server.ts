import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { dayInZone, taskTimezone } from '../../lib/server/tasks';

export const load: LayoutServerLoad = ({ locals, url, cookies }) => {
  // Re-run the server gate on navigation between private routes.
  void url.pathname;
  if (!locals.sessionDeadline) redirect(303, '/login');
  // Дата в шапке — по часовому поясу владельца, с сервера: без рассинхрона при гидратации.
  const zone = taskTimezone(cookies.get('intra-task-zone'));
  const day = dayInZone(Date.now(), zone);
  const label = new Intl.DateTimeFormat('ru-RU', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: zone
  }).format(new Date(day + 'T12:00:00Z'));
  return {
    deadline: locals.sessionDeadline,
    serverTime: Date.now(),
    dayLabel: label.charAt(0).toUpperCase() + label.slice(1)
  };
};
