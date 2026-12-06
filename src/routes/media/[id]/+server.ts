import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { RequestHandler } from './$types';
import { assetPath, getAttachment } from '../../../lib/server/attachments';

const serve: RequestHandler = async ({ params, request, url }) => {
  const item = getAttachment(params.id);
  if (!item) return new Response(null, { status: 404 });
  const path = assetPath(item.id);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile() || info.size !== item.size) return new Response(null, { status: 404 });
  const headers = new Headers({
    'content-type': item.mime, 'accept-ranges': 'bytes', 'content-disposition': url.searchParams.has('download') ? "attachment; filename*=UTF-8''" + encodeURIComponent(item.filename).replace(/'/g,'%27') : 'inline',
    'cross-origin-resource-policy': 'same-origin'
  });
  const range = request.headers.get('range');
  let start = 0;
  let end = item.size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    const invalid = () => {
      headers.set('content-range', 'bytes */' + item.size);
      return new Response(null, { headers, status: 416 });
    };
    if (!match || (!match[1] && !match[2])) return invalid();
    if (match[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else {
      start = Math.max(0, item.size - Number(match[2]));
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) return invalid();
    headers.set('content-range', `bytes ${start}-${end}/${item.size}`);
  }
  headers.set('content-length', String(end - start + 1));
  const body = request.method === 'HEAD' ? null :
    Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>;
  return new Response(body, { headers, status: range ? 206 : 200 });
};

export const GET = serve;
export const HEAD = serve;
