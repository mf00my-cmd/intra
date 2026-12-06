import { catalog, pageNumber, sectionsList } from '../../../lib/server/library';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
  const page = pageNumber(url.searchParams.get('p'));
  return { page, sections: sectionsList(), results: catalog({ section: 'notes', physicalOnly: true, page, sort: 'manual' }) };
};
