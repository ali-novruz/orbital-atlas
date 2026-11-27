/**
 * Vercel Routing Middleware: forwards /api/* to the VPS gateway (a rewrite, so the page stays same-origin and the
 * response body streams through Vercel's proxy untouched). It adds the visitor's IP plus a shared edge key that the
 * repository never contains (ATLAS_EDGE_KEY, set in Vercel and on the VPS): the gateway trusts the IP header only when
 * the key matches, so requests that skip Vercel and hit the origin directly cannot pick their own rate-limit bucket.
 */
import { ipAddress, rewrite } from '@vercel/functions';

const ORIGIN = 'https://orbital-api.alinovruz.tech';

export const config = { matcher: '/api/:path*' };

export default function middleware(request: Request): Response {
  const key = process.env.ATLAS_EDGE_KEY;
  if (!key) throw new Error('ATLAS_EDGE_KEY is not set for this Vercel deployment');
  const ip = ipAddress(request);
  if (!ip) throw new Error('Vercel did not provide the visitor IP');
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.set('x-atlas-edge-key', key);
  headers.set('x-atlas-client-ip', ip);
  return rewrite(new URL(url.pathname + url.search, ORIGIN), { request: { headers } });
}
