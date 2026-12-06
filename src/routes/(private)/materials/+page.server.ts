import { error } from '@sveltejs/kit';
import { folderMaterials, inactiveFolders, libraryFolders } from '../../../lib/server/materials';
import { catalog, pageNumber } from '../../../lib/server/library';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({url}) => {
  const folders = libraryFolders();
  const legacyKind = url.searchParams.get('kind');
  const id = url.searchParams.get('folder') ?? (legacyKind && ['photo','gif','video'].includes(legacyKind) ? legacyKind : null);
  const current = folders.find((folder) => folder.id === id);
  if (id && !current) error(404,'Папка не найдена.');
  const page = pageNumber(url.searchParams.get('p'));
  return {folders,current,page,items:current ? folderMaterials(current,page) : {items:[],more:false},
    hidden:inactiveFolders().filter((folder) => folder.state === 'hidden'),
    legacy:catalog({section:'materials',physicalOnly:true,page:1}).items.length > 0};
};
