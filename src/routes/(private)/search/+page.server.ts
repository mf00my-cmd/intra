import { catalog, pageNumber, sectionsList } from '../../../lib/server/library';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 180);
  const scope = url.searchParams.get('scope') || 'both';
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  const selected = url.searchParams.get('section') || '';
  const sort = url.searchParams.get('sort') || (q ? 'relevance' : 'new');
  const page = pageNumber(url.searchParams.get('p'));
  const sections = sectionsList();
  const section = sections.some(({ id }) => id === selected) ? selected : '';
  const searched = url.searchParams.has('q');
  const results = searched ? catalog({
    query: q, state: scope === 'archive' ? 'archive' : scope === 'active' ? 'active' : 'searchable',
    from, to, section: section || undefined, nested: true, sort, page
  }) : { items: [], more: false };
  return { q, scope, from, to, section, sections, sort, page, results, searched };
};
