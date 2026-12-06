import { openDatabase } from '../../../scripts/database.mjs';

let instance: ReturnType<typeof openDatabase> | undefined;
export const db = () => instance ??= openDatabase();
