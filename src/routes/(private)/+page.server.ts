import type { PageServerLoad } from './$types';
import { hasImportantFinding } from '../../lib/server/vector/memory';
import { availableQuestions } from '../../lib/server/vector/initiatives';

export const load: PageServerLoad = ({depends}) => {
  depends('intra:home-attention');
  return ({
  vectorAttention: availableQuestions().length > 0 || hasImportantFinding(),
  roots: [
    { id: 'notes', href: '/notes', name: 'Заметки', icon: 'layers' },
    { id: 'tasks', href: '/tasks', name: 'Календарь', icon: 'tasks' },
    { id: 'materials', href: '/materials', name: 'Материалы', icon: 'materials' },
    { id: 'vector', href: '/vector', name: 'Вектор', icon: 'vector' }
  ]
});
};
