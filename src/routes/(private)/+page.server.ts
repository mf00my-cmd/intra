import { pins, recent, sectionsList } from '../../lib/server/library';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
  const pinned = pins('');
  const ids = new Set(pinned.map(({ id }) => id));
  return {
    sections: sectionsList(), roots: sectionsList().filter(({ parent_id }) => parent_id === null),
    pins: pinned, recent: recent().filter(({ id }) => !ids.has(id))
  };
};
