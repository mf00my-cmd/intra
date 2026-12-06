import { pinnedTasks } from '../../../lib/server/tasks';
import { pins, sectionsList } from '../../../lib/server/library';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ tasks:pinnedTasks(), items: pins(''), sections: sectionsList() });
