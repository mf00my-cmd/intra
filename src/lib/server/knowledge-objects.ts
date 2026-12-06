import { db } from './db';
import type { ObjectRef } from '../library/connections';

export class KnowledgeError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const objectKinds = ['section', 'entry', 'task', 'material', 'vector'] as const;

export type ObjectState = 'active' | 'archive' | 'trash';
const stateQueries: Record<ObjectRef['kind'], string> = {
  section: "SELECT CASE WHEN id NOT IN (SELECT id FROM live_section) THEN 'trash' ELSE 'active' END state FROM section WHERE id=?",
  entry: "SELECT CASE WHEN id NOT IN (SELECT id FROM live_entry) THEN 'trash' ELSE state END state FROM entry WHERE id=?",
  task: 'SELECT state FROM task WHERE id=?',
  material: 'SELECT state FROM material WHERE id=?',
  vector: "SELECT 'active' state FROM vector_item WHERE id=? AND merged_into IS NULL"
};

export function objectState(ref: ObjectRef): ObjectState | undefined {
  return db().prepare(stateQueries[ref.kind]).get(ref.id)?.state as ObjectState | undefined;
}

export function canReadObject(ref: ObjectRef, includeArchive: boolean) {
  const state = objectState(ref);
  return state === 'active' || (includeArchive && state === 'archive');
}
