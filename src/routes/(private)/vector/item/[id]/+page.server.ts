import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { KnowledgeError } from '../../../../../lib/server/knowledge-objects';
import { editionActivity } from '../../../../../lib/server/vector/edition';
import { db } from '../../../../../lib/server/db';
import { feed,memoryDetail } from '../../../../../lib/server/vector/memory';
export const load:PageServerLoad = ({params,url}) => {
  try {
    const version = Number(url.searchParams.get('version'));
    const detail = memoryDetail(params.id,Number.isSafeInteger(version) && version>0 ? version : undefined);
    const profiles = detail.item.kind==='profile' ? feed('profiles',1).items.map(({id,title}) => ({id,title})) : [];
    return {...detail,profiles,comments:!detail.scrubbed && !detail.unavailable ? editionActivity().comment(params.id) : [],ratings:db().prepare('SELECT verdict FROM vector_quality_feedback WHERE version_id=? ORDER BY at').all(detail.selected).map((row)=>String(row.verdict))};
  } catch (reason) {
    if (reason instanceof KnowledgeError) error(404,reason.message);
    throw reason;
  }
};
