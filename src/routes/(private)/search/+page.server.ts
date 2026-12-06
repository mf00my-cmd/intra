import { searchMaterials } from '../../../lib/server/materials';
import { searchTasks } from '../../../lib/server/tasks';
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
  const sections = sectionsList(true);
  const section = sections.some(({ id }) => id === selected) ? selected : '';
  const searched = url.searchParams.has('q');
  const results = searched ? catalog({
    query: q, state: scope === 'archive' ? 'archive' : scope === 'active' ? 'active' : 'searchable',
    from, to, section: section || undefined, nested: true, sort, page
  }) : { items: [], more: false };
  const byId = new Map(sectionsList().map((item) => [item.id, item]));
  const matches = !section && scope !== 'archive' && !from && !to && q
    ? sections.filter((item) => {
        if (!item.name.toLocaleLowerCase('ru').includes(q.toLocaleLowerCase('ru'))) return false;
        let parent = item.parent_id;
        for (let depth = 0; parent && depth < sections.length; depth++) {
          if (parent === 'notes') return true;
          parent = byId.get(parent)?.parent_id ?? null;
        }
        return false;
      }).sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true })) : [];
  return { q, scope, from, to, section, sections, sort, page, results, searched,
    materials: !section && !from && !to && scope !== 'archive' ? searchMaterials(q,page) : {items:[],more:false},
    tasks: !section && !from && !to ? searchTasks(q,scope,page) : {items:[],more:false},
    topics: matches.slice((page - 1) * 20, page * 20), moreTopics: matches.length > page * 20 };
};
