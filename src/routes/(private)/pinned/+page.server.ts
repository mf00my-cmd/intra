import { pins, sectionsList } from '../../../lib/server/library';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ items: pins(''), sections: sectionsList() });
