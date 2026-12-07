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
  try { indexedDB.deleteDatabase('intra-voice-drafts'); } catch { /* Storage is optional. */ }
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(prefix)) sessionStorage.removeItem(key);
    }
  } catch { /* Storage is optional. */ }
}

type VoiceDraft={id:string;blob:Blob;keep:boolean};
const voiceDb='intra-voice-drafts';
function voiceStorage() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const pending=indexedDB.open(voiceDb,1);
    pending.onupgradeneeded=()=>pending.result.createObjectStore('audio');
    pending.onsuccess=()=>resolve(pending.result);
    pending.onerror=()=>reject(pending.error);
  });
}
async function voiceAccess<T>(mode:IDBTransactionMode,execute:(store:IDBObjectStore)=>IDBRequest<T>) {
  const database=await voiceStorage();
  try {
    return await new Promise<T>((resolve,reject)=>{
      const op=database.transaction('audio',mode);
      const request=execute(op.objectStore('audio'));
      op.oncomplete=()=>resolve(request.result);
      op.onerror=()=>reject(op.error);
      op.onabort=()=>reject(op.error);
    });
  } finally {database.close();}
}
export async function writeVoiceDraft(entry:string,key:string,draft:VoiceDraft) {
  if(endingSession)return;
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},await cryptoKey(key),await draft.blob.arrayBuffer());
  if(!endingSession)await voiceAccess('readwrite',(store)=>store.put({iv,data,id:draft.id,mime:draft.blob.type,keep:draft.keep},entry));
}
export async function readVoiceDraft(entry:string,key:string):Promise<VoiceDraft|undefined> {
  const saved=await voiceAccess('readonly',(store)=>store.get(entry));
  if(!saved)return;
  try {
    const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:saved.iv},await cryptoKey(key),saved.data);
    return {id:saved.id,blob:new Blob([data],{type:saved.mime}),keep:saved.keep};
  } catch {await clearVoiceDraft(entry);}
}
export async function clearVoiceDraft(entry:string) {
  await voiceAccess('readwrite',(store)=>store.delete(entry));
}
