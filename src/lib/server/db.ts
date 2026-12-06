import { openDatabase } from '../../../scripts/database.mjs';

let instance: ReturnType<typeof openDatabase> | undefined;
export function db() {
  if (!instance) {
    instance = openDatabase();
    instance.function('intra_fold', { deterministic: true }, (value) => String(value ?? '').toLocaleLowerCase('ru'));
  }
  return instance;
}
