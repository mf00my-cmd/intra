import { mediaStorage } from '../../../lib/server/attachments';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => mediaStorage();
