import type { PageServerLoad } from './$types';
import { availableQuestions } from '../../lib/server/vector/initiatives';

import { db } from '../../lib/server/db';
import { sectionsList } from '../../lib/server/library';
import { withTopicMetrics } from '../../lib/server/topic-metrics';
import { calendarTasks, dayInZone, taskTimezone } from '../../lib/server/tasks';
import { settings } from '../../lib/server/vector/context';
import { providerSettings } from '../../lib/server/vector/provider';
import { kindLabels, type vectorKinds } from '../../lib/library/vector';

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

export const load: PageServerLoad = ({ depends, cookies }) => {
  depends('intra:home-attention');
  const notes = withTopicMetrics(sectionsList(true)).find(item => item.id === 'notes');
  const zone = taskTimezone(cookies.get('intra-task-zone'));
  const day = dayInZone(Date.now(), zone);
  const materials = db().prepare("SELECT count(*) AS n FROM material WHERE state='active'").get();
  const overdue = db().prepare(`SELECT count(*) AS n FROM task WHERE state='active' AND status!='done' AND
    (due_at<? OR (due_at IS NULL AND due_day<?))`).get(Date.now(), day) as { n: number } | undefined;

  const questions = availableQuestions();
  const state = settings();
  const config = providerSettings();
  const last = db().prepare(
    "SELECT max(CASE WHEN state='done' THEN updated_at END) AS at FROM vector_job"
  ).get() as { at: number | null } | undefined;
  const paused = state.paused || !state.autonomy_at || !config.configured;

  // Последняя опубликованная мысль Вектора — реальный текст, не заглушка.
  const row = db().prepare(`SELECT i.kind,i.title,i.updated_at,v.payload,v.scrubbed
    FROM vector_item i JOIN vector_version v ON v.id=(SELECT max(id) FROM vector_version WHERE item_id=i.id)
    WHERE i.merged_into IS NULL AND i.publication=1 AND i.kind NOT IN ('profile','direction')
    ORDER BY i.updated_at DESC LIMIT 1`).get() as
    { kind: string; title: string; updated_at: number; payload: string; scrubbed: number } | undefined;

  let thought: { kind: string; title: string; summary: string; at: string } | null = null;
  if (row && !row.scrubbed) {
    const payload = JSON.parse(row.payload) as { summary?: string; narrative?: string; significance?: string };
    const text = (payload.summary || payload.significance || payload.narrative || '').trim();
    thought = {
      kind: kindLabels[row.kind as typeof vectorKinds[number]] ?? 'Мысль',
      title: row.title.trim() || 'Без заголовка',
      summary: text.length > 200 ? text.slice(0, 200).replace(/[,;:\s]+\S*$/, '') + '…' : text,
      at: relative(row.updated_at) ?? ''
    };
  }
  const total = db().prepare(
    "SELECT count(*) AS n FROM vector_item WHERE merged_into IS NULL AND publication=1 AND kind NOT IN ('profile','direction')"
  ).get() as { n: number } | undefined;

  return {
  counts: { topics: notes?.topic_count ?? null, notes: notes?.note_count ?? null,
    tasks: calendarTasks(day, day, day, zone, 1, 1).selectedTasks.length,
    overdue: Number(overdue?.n ?? 0),
    materials: Number(materials?.n ?? 0) },
  vectorAttention: questions.length > 0,
  vector: {
    questions: questions.length,
    status: paused ? 'paused' : 'live',
    last: relative(Number(last?.at ?? 0)) ?? null,
    thought,
    total: Number(total?.n ?? 0)
  },
  roots: [
    { id: 'notes', href: '/notes', name: 'Заметки', icon: 'notes' },
    { id: 'tasks', href: '/tasks', name: 'Календарь', icon: 'tasks' },
    { id: 'materials', href: '/materials', name: 'Материалы', icon: 'materials' },
    { id: 'vector', href: '/vector', name: 'Вектор', icon: 'vector' }
  ]
  };
};
