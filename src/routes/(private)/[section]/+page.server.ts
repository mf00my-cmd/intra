import { withTopicMetrics } from '../../../lib/server/topic-metrics';
import { includedSections } from '../../../lib/server/connections';
import { listAttachments } from '../../../lib/server/attachments';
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
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  const onlyPinned = url.searchParams.get('pinned') === '1';
  const withAssets = url.searchParams.get('assets') === '1';
  const topicsOnly = section?.id === 'notes';
  const path = [];
  let parent = section?.parent_id;
  while (parent && path.length < sections.length) {
    const item = sections.find(({ id }) => id === parent);
    if (!item) break;
    path.unshift(item);
    parent = item.parent_id;
  }

  const topic = path[0]?.id === 'notes' ? path[1] ?? section : undefined;
  const mediaKind = url.searchParams.get('kind');
  const media = section?.id === 'materials' && (mediaKind === 'photo' || mediaKind === 'gif' || mediaKind === 'video')
    ? listAttachments(mediaKind, page) : undefined;
  const filter = { section: section?.id, state, page, date: period, sort,
    nested: mode === 'all' || mode === 'dates', skipPins: mode === 'sections' && !topic,
    pinFirst: Boolean(topic), from, to, onlyPinned, withAssets };
  const treeSections = topic || topicsOnly ? withTopicMetrics(sections) : sections;
  return {
    topic, topicNavigation: topic ? { current: section, path, sections: treeSections } : undefined, from, to, onlyPinned, withAssets, media, mediaKind,
    section, sections: treeSections, state, path, mode, period, page, sort,
    included: section && !topicsOnly ? includedSections(section.id).filter((item) =>
      !sections.some((candidate) => candidate.id === item.id && candidate.parent_id === section.id)) : [],
    counts: section && !topicsOnly ? childCounts(section.id) : {},
    children: section ? sections.filter((item) => item.parent_id === section.id) : [],
    pinned: section && !topicsOnly && !topic && mode === 'sections' ? pins(section.id) : [],
    results: topicsOnly || (mode === 'dates' && period.length !== 10) ? { items: [], more: false } : catalog(filter),
    periods: !topicsOnly && mode === 'dates' && period.length !== 10 ? calendar(filter) : [],
    recent: !topicsOnly && mode === 'recent' ? recent(true) : []
  };
};
