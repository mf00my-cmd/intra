import { error } from '@sveltejs/kit';
import { calendar, calendarBounds, catalog, childCounts, getSection, pageNumber, pins, recent, sectionsList } from '../../../lib/server/library';
import type { EntryState } from '../../../lib/library/model';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
  const section = getSection(params.section);
  const state: EntryState = params.section === 'archive' ? 'archive' : params.section === 'trash' ? 'trash' : 'active';
  if (!section && state === 'active') error(404, 'Раздел не найден');
  const sections = sectionsList();
  const requestedMode = url.searchParams.get('mode') ?? '';
  const mode = section && ['all', 'dates', 'recent'].includes(requestedMode) ? requestedMode : 'sections';
  const date = url.searchParams.get('date') ?? '';
  const period = calendarBounds(date) ? date : '';
  const page = pageNumber(url.searchParams.get('p'));
  const sort = url.searchParams.get('sort') || (section && mode === 'sections' ? 'manual' : 'new');
  const globalCatalog = section?.id === 'notes' && (mode === 'all' || mode === 'dates');
  const filter = { section: globalCatalog ? undefined : section?.id, state, page, date: period, sort,
    nested: mode === 'all' || mode === 'dates', skipPins: mode === 'sections' };
  const path = [];
  let parent = section?.parent_id;
  while (parent && path.length < sections.length) {
    const item = sections.find(({ id }) => id === parent);
    if (!item) break;
    path.unshift(item);
    parent = item.parent_id;
  }

  return {
    section, sections, state, path, mode, period, page, sort,
    counts: section ? childCounts(section.id) : {},
    children: section ? sections.filter((item) => item.parent_id === section.id) : [],
    pinned: section && mode === 'sections' ? pins(section.id) : [],
    results: mode === 'dates' && period.length !== 10 ? { items: [], more: false } : catalog(filter),
    periods: mode === 'dates' && period.length !== 10 ? calendar(filter) : [],
    recent: mode === 'recent' ? recent(true) : []
  };
};
