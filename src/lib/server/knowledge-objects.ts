import { db } from './db';
import type { ObjectRef } from '../library/connections';

export class KnowledgeError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const objectKinds = ['section', 'entry'] as const;

export type ObjectState = 'active' | 'archive' | 'trash';
const stateQueries: Record<ObjectRef['kind'], string> = {
  section: "SELECT 'active' state FROM section WHERE id=?",
  entry: 'SELECT state FROM entry WHERE id=?'
};

export function objectState(ref: ObjectRef): ObjectState | undefined {
  return db().prepare(stateQueries[ref.kind]).get(ref.id)?.state as ObjectState | undefined;
}

export function canReadObject(ref: ObjectRef, includeArchive: boolean) {
  const state = objectState(ref);
  return state === 'active' || (includeArchive && state === 'archive');
}
