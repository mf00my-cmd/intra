import type { PageServerLoad } from './$types';
import { previewData } from './shared';
import { availableQuestions } from '../../../lib/server/vector/initiatives';
import { db } from '../../../lib/server/db';
import { settings } from '../../../lib/server/vector/context';
import { providerSettings } from '../../../lib/server/vector/provider';
import { dayInZone, taskTimezone } from '../../../lib/server/tasks';

const relative = (at: number | null): string | null => {
  if (!at) return null;
  const minutes = Math.floor((Date.now() - at) / 60000);
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'вчера' : `${days} дн назад`;
};

const dayLabel = (day: string, today: string, zone: string) => {
  if (day === today) return 'сегодня';
  const tomorrow = dayInZone(Date.now() + 86_400_000, zone);
  if (day === tomorrow) return 'завтра';
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(day + 'T12:00:00Z')).replace('.', '');
};

export const load: PageServerLoad = ({ cookies }) => {
  const config = providerSettings();
  const state = settings();
  const questions = availableQuestions();
  const last = db().prepare(
    "SELECT max(CASE WHEN state='done' THEN updated_at END) AS at FROM vector_job"
  ).get() as { at: number | null } | undefined;
  const active = state.paused || !state.autonomy_at || !config.configured;

  // «Сейчас» внизу: ближайшая задача из календаря и просроченное. Только чтение.
  const zone = taskTimezone(cookies.get('intra-task-zone'));
  const today = dayInZone(Date.now(), zone);
  const now = Date.now();
  const overdue = db().prepare(`SELECT count(*) AS n FROM task WHERE state='active' AND status!='done' AND
    (due_at<? OR (due_at IS NULL AND due_day<?))`).get(now, today) as { n: number } | undefined;

  const candidate = db().prepare(`SELECT id,title,due_at,due_day FROM task
    WHERE state='active' AND status!='done' AND due_day IS NOT NULL AND
      (due_day>? OR (due_day=? AND (due_at IS NULL OR due_at>=?)))
    ORDER BY due_day,due_at IS NULL,due_at LIMIT 1`).get(today, today, now) as
    { id: string; title: string; due_at: number | null; due_day: string } | undefined;

  let next: { id: string; title: string; when: string } | null = null;
  if (candidate) {
    const time = candidate.due_at === null ? '' :
      new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: zone }).format(candidate.due_at);
    const day = dayLabel(candidate.due_day, today, zone);
    next = {
      id: candidate.id,
      title: candidate.title,
      when: [day, time].filter(Boolean).join(', ') || 'весь день'
    };
  }

  // Неделя: семь дней от сегодня, с числом незакрытых задач на каждый.
  const days = Array.from({ length: 7 }, (_, index) => dayInZone(now + index * 86_400_000, zone));
  const perDay = db().prepare(`SELECT due_day,count(*) AS n FROM task
    WHERE state='active' AND status!='done' AND due_day IN (SELECT value FROM json_each(?))
    GROUP BY due_day`).all(JSON.stringify(days)) as { due_day: string; n: number }[];
  const load = new Map(perDay.map((row) => [row.due_day, Number(row.n)]));
  const week = days.map((day, index) => ({
    day,
    weekday: new Intl.DateTimeFormat('ru-RU', { weekday: 'short', timeZone: 'UTC' })
      .format(new Date(day + 'T12:00:00Z')).replace('.', ''),
    date: Number(day.slice(8, 10)),
    count: load.get(day) ?? 0,
    today: index === 0
  }));

  return {
    ...previewData(cookies),
    vector: {
      questions: questions.length,
      status: active ? 'paused' : 'live',
      last: relative(Number(last?.at ?? 0)) ?? null
    },
    agenda: { today, overdue: Number(overdue?.n ?? 0), next, zone, now: Date.now(), week }
  };
};
