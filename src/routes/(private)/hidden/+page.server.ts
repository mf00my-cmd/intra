import { specialSections } from '../../../lib/server/section-lifecycle';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = () => ({ items: specialSections('hidden') });
