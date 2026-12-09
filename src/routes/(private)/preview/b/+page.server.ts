import type { PageServerLoad } from './$types';
import { previewData } from '../shared';

export const load: PageServerLoad = ({ cookies }) => previewData(cookies);
