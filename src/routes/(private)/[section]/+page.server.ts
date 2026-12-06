import { error } from '@sveltejs/kit';
import { sections } from '../../../lib/sections';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
  const section = sections.find(({ id }) => id === params.section);
  if (!section) error(404, 'Раздел не найден');
  return { section };
};
