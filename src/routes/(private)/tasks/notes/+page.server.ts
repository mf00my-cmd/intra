import { catalog, pageNumber, sectionsList } from '../../../../lib/server/library';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({url}) => {
  const page = pageNumber(url.searchParams.get('p'));
  return { page, sections: sectionsList(true), results: catalog({ section:'tasks', physicalOnly:true, page,sort:'manual' }) };
};
