import type { PageServerLoad } from './$types';
import { previewData } from './shared';
import { availableQuestions } from '../../../lib/server/vector/initiatives';
import { db } from '../../../lib/server/db';
import { settings } from '../../../lib/server/vector/context';
import { providerSettings } from '../../../lib/server/vector/provider';
import { recent } from '../../../lib/server/library';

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

export const load: PageServerLoad = ({ cookies }) => {
  const config = providerSettings();
  const state = settings();
  const questions = availableQuestions();
  const last = db().prepare(
    "SELECT max(CASE WHEN state='done' THEN updated_at END) AS at FROM vector_job"
  ).get() as { at: number | null } | undefined;
  const active = state.paused || !state.autonomy_at || !config.configured;

  // «Продолжить»: реально недавно открытые записи, иначе — недавно изменённые.
  const viewed = recent(true);
  const source = viewed.length ? viewed : recent(false);
  const recentItems = source.slice(0, 3).map((entry) => ({
    id: entry.id,
    title: entry.title.trim() || 'Без заголовка',
    section: entry.section_id
  }));

  return {
    ...previewData(cookies),
    vector: {
      questions: questions.length,
      status: active ? 'paused' : 'live',
      last: relative(Number(last?.at ?? 0)) ?? null
    },
    recent: recentItems
  };
};
