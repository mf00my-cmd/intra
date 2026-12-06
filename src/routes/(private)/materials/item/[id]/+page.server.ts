import { error } from '@sveltejs/kit';
import { getMaterial, libraryFolders, placements } from '../../../../../lib/server/materials';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({params,url}) => {
  const item = getMaterial(params.id);
  if (!item) error(404,'Материал не найден.');
  const folders = libraryFolders();
  const current = folders.find((folder) => folder.id === url.searchParams.get('folder'));
  return {item,folders,current,places:placements(item.id)};
};
