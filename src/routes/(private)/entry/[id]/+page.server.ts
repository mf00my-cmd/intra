import { objectState } from '../../../../lib/server/knowledge-objects';
import { withTopicMetrics } from '../../../../lib/server/topic-metrics';
import { createHash } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { getEntry, getVersion, linkedTopics, pageNumber, pinScopes, related, sectionsList, versions } from '../../../../lib/server/library';
import type { Section } from '../../../../lib/library/model';
import { sessionCookie } from '../../../../lib/server/auth';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url, cookies }) => {
  const entry = getEntry(params.id);
  if (!entry || (entry.state !== 'trash' && objectState({ kind:'entry',id:params.id }) === 'trash')) error(404, 'Запись не найдена.');
  const historyPage = pageNumber(url.searchParams.get('hp'));
  const allVersions = versions(entry.id, historyPage);
  const number = Number(url.searchParams.get('version'));
  const version = Number.isSafeInteger(number) && number > 0 ? getVersion(entry.id, number) : undefined;
  const token = cookies.get(sessionCookie);
  if (!token) error(401, 'Требуется вход.');
  const draftKey = createHash('sha256').update('intra:local-draft:' + token).digest('hex');
  const sections = sectionsList();
  const from = url.searchParams.get('from') ?? '';
  const current = sections.find(({ id }) => id === from) ?? sections.find(({ id }) => id === entry.section_id);
  const path: Section[] = [];
  let parent = current?.parent_id;
  while (parent && path.length < sections.length) {
    const ancestor = sections.find(({ id }) => id === parent);
    if (!ancestor) break;
    path.unshift(ancestor);
    parent = ancestor.parent_id;
  }
  return {
    entry, sections, topicNavigation: path[0]?.id === 'notes' ? { current, path, sections: withTopicMetrics(sectionsList(true)) } : undefined, scopes: pinScopes(entry.id), related: related(entry.id), linkedTopics: linkedTopics(entry.id),
    versions: allVersions, version, historyPage, hasVersions: historyPage > 1 || allVersions.items.length > 0,
    from,
    find: (url.searchParams.get('find') ?? '').trim().slice(0, 120),
    draftKey, edit: url.searchParams.get('edit') === '1', history: url.searchParams.get('history') === '1'
  };
};
