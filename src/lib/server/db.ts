import { openDatabase } from '../../../scripts/database.mjs';

let instance: ReturnType<typeof openDatabase> | undefined;
export function db() {
  if (!instance) {
    instance = openDatabase();
    instance.function('intra_fold', { deterministic: true }, (value) => String(value ?? '').toLocaleLowerCase('ru'));
  }
  return instance;
}

// Explicit lifecycle for isolated in-process tests; normal server connections remain singleton.
export function resetDatabaseForTests() {
  if (!process.env.TEST_WORKER_INDEX) throw new Error('Database reset is reserved for Playwright workers');
  instance?.close();
  instance = undefined;
}
