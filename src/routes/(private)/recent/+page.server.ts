import { recent, sectionsList } from '../../../lib/server/library';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ items: recent(true), sections: sectionsList() });
