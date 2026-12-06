import { calendarTasks, dayInZone, taskTimezone, validDay } from '../../../lib/server/tasks';
import { catalog, pageNumber } from '../../../lib/server/library';
import type { PageServerLoad } from './$types';

const days = 86_400_000;
const asDate = (day: string) => new Date(day + 'T12:00:00Z');
const iso = (date: Date) => date.toISOString().slice(0,10);
const offset = (date: Date, count: number) => new Date(date.getTime() + count * days);
export const load: PageServerLoad = ({ url, cookies }) => {
  const preferred = url.searchParams.get('tz') ?? cookies.get('intra-task-zone');
  const timezone = taskTimezone(preferred);
  if (url.searchParams.has('tz')) cookies.set('intra-task-zone', timezone, { path:'/', maxAge: 31536000, sameSite:'lax' });
  const requested = url.searchParams.get('date') ?? '';
  const selected = validDay(requested) ? requested : dayInZone(Date.now(), timezone);
  const current = asDate(selected);
  const mode = url.searchParams.get('mode') ?? 'month';
  const view = mode === 'day' || mode === 'week' ? mode : 'month';
  const first = view === 'month' ? asDate(selected.slice(0,7) + '-01') : current;
  const monday = offset(first, -((first.getUTCDay()+6)%7));
  const start = view === 'day' ? current : monday;
  const count = view === 'day' ? 1 : view === 'week' ? 7 : 42;
  function step(direction: number) {
    if (view === 'month') {
      const target = asDate(selected.slice(0,7) + '-01');
      target.setUTCMonth(target.getUTCMonth() + direction);
      return iso(target);
    }
    return iso(offset(current, direction * count));
  }
  const overduePage = pageNumber(url.searchParams.get('overdue'));
  const undatedPage = pageNumber(url.searchParams.get('undated'));
  return { selected, overduePage, undatedPage, timezone, configured: Boolean(preferred), view, prev: step(-1), next: step(1),
    dates: Array.from({ length: count }, (_,index) => iso(offset(start,index))),
    ...calendarTasks(iso(start),iso(offset(start,count-1)),selected,timezone,overduePage,undatedPage),
    legacyNotes: catalog({ section:'tasks', physicalOnly:true, page:1 }).items.length > 0 };
};
