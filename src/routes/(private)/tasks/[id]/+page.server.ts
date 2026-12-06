import { error } from '@sveltejs/kit';
import { childTasks, getTask } from '../../../../lib/server/tasks';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({ params, url }) => {
  const task = getTask(params.id);
  if (!task) error(404,'Задача не найдена.');
  const target = url.searchParams.get('return');
  const returnTo = target && /^\/tasks(?:\?|$)/.test(target) ? target : '/tasks';
  return { task, returnTo, children: childTasks(task.id), parent: task.parent_task ? getTask(task.parent_task) : undefined };
};
