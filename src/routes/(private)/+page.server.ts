import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
  roots: [
    { id: 'notes', href: '/notes', name: 'Заметки', icon: 'layers' },
    { id: 'tasks', href: '/tasks', name: 'Календарь', icon: 'tasks' },
    { id: 'materials', href: '/materials', name: 'Материалы', icon: 'materials' },
    { id: 'vector', href: '/vector', name: 'Вектор', icon: 'vector' }
  ]
});
