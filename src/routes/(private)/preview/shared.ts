import { availableQuestions } from '../../../lib/server/vector/initiatives';
import { db } from '../../../lib/server/db';
import { sectionsList } from '../../../lib/server/library';
import { withTopicMetrics } from '../../../lib/server/topic-metrics';
import { calendarTasks, dayInZone, taskTimezone } from '../../../lib/server/tasks';

// Общий источник данных для прототипов главной. Только чтение.
export function previewData(cookies: { get(name: string): string | undefined }) {
  const notes = withTopicMetrics(sectionsList(true)).find((item) => item.id === 'notes');
  const zone = taskTimezone(cookies.get('intra-task-zone'));
  const day = dayInZone(Date.now(), zone);
  const materials = db().prepare("SELECT count(*) AS n FROM material WHERE state='active'").get();
  return {
    counts: {
      topics: notes?.topic_count ?? null,
      notes: notes?.note_count ?? null,
      tasks: calendarTasks(day, day, day, zone, 1, 1).selectedTasks.length,
      materials: Number(materials?.n ?? 0)
    },
    vectorAttention: availableQuestions().length > 0,
    roots: [
      { id: 'notes', href: '/notes', name: 'Темы', icon: 'notes' },
      { id: 'tasks', href: '/tasks', name: 'Задачи', icon: 'tasks' },
      { id: 'materials', href: '/materials', name: 'Материалы', icon: 'materials' },
      { id: 'vector', href: '/vector', name: 'Вектор', icon: 'vector' }
    ]
  };
}
