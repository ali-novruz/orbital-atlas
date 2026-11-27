/**
 * Response compression shared by the static server and the API gateway: brotli (preferred) or gzip for text-like
 * bodies, computed once per body (zlib thread pool, off the event loop) and memoised by buffer identity.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const br = promisify(brotliCompress);
const gz = promisify(gzip);
const COMPRESSIBLE = /^(text\/|application\/(json|javascript|xml|wasm|geo\+json)|image\/svg)/;
const MIN_BYTES = 1024;
const memo = new WeakMap<Buffer, { br?: Promise<Buffer>; gzip?: Promise<Buffer> }>();

export const isCompressible = (type: string) => COMPRESSIBLE.test(type);

/** Accept-Encoding with q-values: an encoding listed with q=0 is refused. */
export function pickEncoding(req: IncomingMessage): 'br' | 'gzip' | null {
  const q = new Map<string, number>();
  for (const part of String(req.headers['accept-encoding'] ?? '').split(',')) {
    const [name, ...params] = part.trim().toLowerCase().split(';');
    if (!name) continue;
    const qp = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    q.set(name, qp ? Number(qp.slice(2)) : 1);
  }
  const ok = (e: string) => (q.has(e) ? q.get(e)! : q.has('*') ? q.get('*')! : 0) > 0;
  if (ok('br')) return 'br';
  if (ok('gzip')) return 'gzip';
  return null;
}

/** Ends the response with `body`, compressed when the client accepts it and the type benefits. */
export async function endCompressed(req: IncomingMessage, res: ServerResponse, type: string, body: Buffer, quality = 6) {
  if (res.destroyed || res.writableEnded) return;
  const compressible = isCompressible(type) && body.length >= MIN_BYTES;
  if (compressible) res.setHeader('Vary', 'Accept-Encoding');
  const enc = compressible ? pickEncoding(req) : null;
  if (!enc) {
    res.setHeader('Content-Length', body.length);
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  let m = memo.get(body);
  if (!m) memo.set(body, (m = {}));
  let out = m[enc];
  if (!out) {
    out =
      enc === 'br'
        ? br(body, { params: { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } })
        : gz(body, { level: Math.min(9, quality + 1) });
    m[enc] = out;
    const entry = m;
    out.catch(() => delete entry[enc]); // a failed compression must not stick to this body
  }
  const z = await out;
  if (res.headersSent || res.destroyed) return; // client went away meanwhile
  res.setHeader('Content-Encoding', enc);
  res.setHeader('Content-Length', z.length);
  res.end(req.method === 'HEAD' ? undefined : z);
}
