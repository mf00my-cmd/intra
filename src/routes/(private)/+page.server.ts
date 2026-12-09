import type { PageServerLoad } from './$types';
import { hasImportantFinding } from '../../lib/server/vector/memory';
import { availableQuestions } from '../../lib/server/vector/initiatives';

import { db } from '../../lib/server/db';
import { sectionsList } from '../../lib/server/library';
import { withTopicMetrics } from '../../lib/server/topic-metrics';
import { calendarTasks, dayInZone, taskTimezone } from '../../lib/server/tasks';

export const load: PageServerLoad = ({depends, cookies}) => {
  depends('intra:home-attention');
  const notes = withTopicMetrics(sectionsList(true)).find(item => item.id === 'notes');
  const zone = taskTimezone(cookies.get('intra-task-zone'));
  const day = dayInZone(Date.now(), zone);
  const materials = db().prepare("SELECT count(*) AS n FROM material WHERE state='active'").get();
  return ({
  counts: { topics: notes?.topic_count ?? null, notes: notes?.note_count ?? null,
    tasks: calendarTasks(day, day, day, zone, 1, 1).selectedTasks.length,
    materials: Number(materials?.n ?? 0) },
  vectorAttention: availableQuestions().length > 0 || hasImportantFinding(),
  roots: [
    { id: 'notes', href: '/notes', name: 'Заметки', icon: 'layers' },
    { id: 'tasks', href: '/tasks', name: 'Календарь', icon: 'tasks' },
    { id: 'materials', href: '/materials', name: 'Материалы', icon: 'materials' },
    { id: 'vector', href: '/vector', name: 'Вектор', icon: 'vector' }
  ]
});
};
