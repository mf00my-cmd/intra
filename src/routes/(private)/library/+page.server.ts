import { sectionsList } from '../../../lib/server/library';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => ({
  sections: sectionsList(), parent: url.searchParams.get('parent') ?? ''
});
