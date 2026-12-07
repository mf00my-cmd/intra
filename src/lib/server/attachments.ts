import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, statfs, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileTypeFromBuffer } from 'file-type';
import { db } from './db';

export const maximumAttachment = 200 * 1024 * 1024;
const minimumFree = 256 * 1024 * 1024;
const allowed = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/heic', 'image/heif',
  'video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'
]);
const libraryFormats = new Set([
  'audio/mpeg','audio/mp4','audio/ogg','audio/wav','audio/flac','audio/aac','audio/x-wav','audio/opus',
  'application/pdf','application/epub+zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation'
]);
export const assetId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const root = () => resolve(process.env.INTRA_MEDIA_DIR || 'data/media');
export const assetPath = (id: string) => join(root(), id);
let reserved = 0;

export class AttachmentError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export type Attachment = { id: string; filename: string; mime: string; kind: 'image' | 'video' | 'file'; size: number };

export function getAttachment(id: string) {
  if (!assetId.test(id)) return undefined;
  return db().prepare('SELECT id,filename,mime,kind,size FROM attachment WHERE id=?').get(id) as Attachment | undefined;
}

export function listAttachments(kind?: 'photo' | 'gif' | 'video', page = 1) {
  const match = kind === 'photo' ? "AND a.kind='image' AND a.mime!='image/gif'"
    : kind === 'gif' ? "AND a.mime='image/gif'" : kind === 'video' ? "AND a.kind='video'" : '';
  const items = db().prepare(`SELECT a.id,a.filename,a.mime,a.kind,a.size FROM attachment a
    WHERE a.kind IN ('image','video') AND (EXISTS(SELECT 1 FROM entry_attachment ea JOIN entry e ON e.id=ea.entry_id
      WHERE ea.attachment_id=a.id AND e.state!='trash') OR EXISTS(
        SELECT 1 FROM material WHERE asset_id=a.id AND state='active'
      )) ${match}
    ORDER BY a.rowid DESC LIMIT 25 OFFSET ?`).all((page - 1) * 24) as Attachment[];
  return { items: items.slice(0, 24), more: items.length > 24 };
}

export async function mediaStorage() {
  const space = await statfs(root()).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return statfs(dirname(root()));
  });
  const inventory = db().prepare('SELECT count(*) n,coalesce(sum(size),0) bytes FROM attachment').get();
  return { files: Number(inventory?.n), used: Number(inventory?.bytes), available: space.bavail * space.bsize };
}

export function syncAttachments(id: string, attachments: Map<string, string>) {
  for (const [asset, kind] of attachments) {
    if (getAttachment(asset)?.kind !== kind) throw new AttachmentError(422, 'Вложение отсутствует или повреждено.');
  }
  db().prepare('DELETE FROM entry_attachment WHERE entry_id=?').run(id);
  const link = db().prepare('INSERT INTO entry_attachment VALUES (?,?)');
  const retain = db().prepare('UPDATE attachment SET retired_at=NULL WHERE id=?');
  for (const asset of attachments.keys()) { link.run(id, asset); retain.run(asset); }
  retireUnlinked();
}

export function retireUnlinked() {
  db().prepare(`UPDATE attachment SET retired_at=? WHERE retired_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM entry_attachment WHERE attachment_id=attachment.id)
    AND NOT EXISTS(SELECT 1 FROM version_attachment WHERE attachment_id=attachment.id)
    AND NOT EXISTS(SELECT 1 FROM material WHERE asset_id=attachment.id)`).run(Date.now());
}

export function copyAttachmentLinks(entry: string, version: number | bigint) {
  db().prepare('INSERT INTO version_attachment SELECT ?,attachment_id FROM entry_attachment WHERE entry_id=?').run(version, entry);
}

export async function reapDetached() {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const rows = db().prepare(`DELETE FROM attachment WHERE retired_at < ?
    AND NOT EXISTS(SELECT 1 FROM entry_attachment WHERE attachment_id=attachment.id)
    AND NOT EXISTS(SELECT 1 FROM version_attachment WHERE attachment_id=attachment.id)
    AND NOT EXISTS(SELECT 1 FROM material WHERE asset_id=attachment.id) RETURNING id`).all(cutoff);
  for (const row of rows) await unlink(assetPath(String(row.id))).catch(() => undefined);
}

function nameFromHeader(value: string | null) {
  try {
    return (decodeURIComponent(value ?? '').replace(/[\x00-\x1f\x7f/\\]/g, '').trim() || 'Вложение').slice(0, 120);
  } catch { return 'Вложение'; }
}

export async function uploadAttachment(request: Request, material = false) {
  const length = Number(request.headers.get('content-length'));
  if (!request.body || !Number.isSafeInteger(length) || length < 1) {
    throw new AttachmentError(411, 'Не удалось определить размер файла.');
  }
  if (length > maximumAttachment) throw new AttachmentError(413, 'Размер файла превышает 200 МБ.');
  await mkdir(root(), { recursive: true, mode: 0o700 });
  await reapDetached();
  const space = await statfs(root());
  if (space.bavail * space.bsize - reserved - length < minimumFree) {
    throw new AttachmentError(507, 'На сервере недостаточно свободного места.');
  }
  reserved += length;
  const id = randomUUID();
  const temporary = join(root(), '.upload-' + id);
  const final = assetPath(id);
  let size = 0;
  let mime = '';
  let prefix = Buffer.alloc(0);
  let published = false;
  const filename = nameFromHeader(request.headers.get('x-intra-filename'));
  async function sniff() {
    const type = await fileTypeFromBuffer(prefix).catch(() => undefined);
    const ext=/\.(txt|md|markdown)$/i.exec(filename)?.[1]?.toLowerCase();
    const validText=ext && material && !type && !prefix.some((value)=>value<32 && ![9,10,13].includes(value));
    if (validText) {
      try { new TextDecoder('utf-8',{fatal:true}).decode(prefix,{stream:true}); }
      catch {throw new AttachmentError(415,'Текстовый файл должен быть в UTF-8.');}
      mime=ext==='txt'?'text/plain':'text/markdown';
    } else {
      if (!type || (!allowed.has(type.mime) && !(material && libraryFormats.has(type.mime)))) throw new AttachmentError(415, 'Этот формат вложения не поддерживается.');
      mime = type.mime;
    }
  }
  const verify = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > length || size > maximumAttachment) {
        done(new AttachmentError(413, 'Размер файла превышает заявленный предел.'));
        return;
      }
      if (!mime) prefix = Buffer.concat([prefix, chunk.subarray(0, 4100 - prefix.length)]);
      if (!mime && prefix.length >= 4100) void sniff().then(() => done(null, chunk), done);
      else done(null, chunk);
    },
    flush(done) {
      if (size !== length) { done(new AttachmentError(400, 'Файл получен не полностью.')); return; }
      if (!mime) void sniff().then(() => done(), done);
      else done();
    }
  });
  try {
    await pipeline(Readable.fromWeb(request.body as import('node:stream/web').ReadableStream), verify,
      createWriteStream(temporary, { flags: 'wx', mode: 0o600 }), { signal: request.signal });
    request.signal.throwIfAborted();
    await rename(temporary, final);
    published = true;
    const kind = mime.startsWith('video/') ? 'video' : mime.startsWith('image/') ? 'image' : 'file';
    db().prepare('INSERT INTO attachment VALUES(?,?,?,?,?,?)').run(id, filename, mime, kind, size, Date.now());
    return { id, filename, mime, kind, size } satisfies Attachment;
  } catch (reason) {
    if (published) await unlink(final).catch(() => undefined);
    if ((reason as NodeJS.ErrnoException)?.code === 'ENOSPC') {
      throw new AttachmentError(507, 'На сервере недостаточно свободного места.');
    }
    throw reason;
  } finally {
    reserved -= length;
    await unlink(temporary).catch(() => undefined);
  }
}
