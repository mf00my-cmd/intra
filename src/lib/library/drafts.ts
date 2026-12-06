import type { JSONContent } from '@tiptap/core';

export type Draft = { title: string; document: JSONContent; base: number };
const prefix = 'intra-draft:';
let endingSession = false;
export const sessionEnding = () => endingSession;

async function cryptoKey(hex: string) {
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], (part) => parseInt(part, 16));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function writeDraft(id: string, key: string, draft: Draft) {
  if (endingSession) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const result = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(key),
    new TextEncoder().encode(JSON.stringify(draft)));
  const bytes = new Uint8Array(result);
  let ciphertext = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    ciphertext += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  if (endingSession) return;
  sessionStorage.setItem(prefix + id, btoa(String.fromCharCode(...iv) + ciphertext));
}

export async function readDraft(id: string, key: string): Promise<Draft | null> {
  const stored = sessionStorage.getItem(prefix + id);
  if (!stored) return null;
  try {
    const bytes = Uint8Array.from(atob(stored), (character) => character.charCodeAt(0));
    const result = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) },
      await cryptoKey(key), bytes.subarray(12));
    return JSON.parse(new TextDecoder().decode(result));
  } catch {
    clearDraft(id);
    return null;
  }
}

export function clearDraft(id: string) {
  try { sessionStorage.removeItem(prefix + id); } catch { /* Storage is optional. */ }
}

export function clearDrafts() {
  endingSession = true;
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(prefix)) sessionStorage.removeItem(key);
    }
  } catch { /* Storage is optional. */ }
}
