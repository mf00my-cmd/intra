import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { KnowledgeError } from '../../../../../lib/server/knowledge-objects';
import { feed,memoryDetail } from '../../../../../lib/server/vector/memory';
export const load:PageServerLoad = ({params,url}) => {
  try {
    const version = Number(url.searchParams.get('version'));
    const detail = memoryDetail(params.id,Number.isSafeInteger(version) && version>0 ? version : undefined);
    const profiles = detail.item.kind==='profile' ? feed('profiles',1).items.map(({id,title}) => ({id,title})) : [];
    return {...detail,profiles};
  } catch (reason) {
    if (reason instanceof KnowledgeError) error(404,reason.message);
    throw reason;
  }
};
