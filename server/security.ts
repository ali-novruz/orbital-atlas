/**
 * HTTP security headers for both static files and the /api/* gateway.
 *
 * CSP is strict on script execution (no 'unsafe-inline' scripts, no 'unsafe-eval'), while permitting
 * WebAssembly ('wasm-unsafe-eval') for Three.js Draco/Basis decoders, blob: workers/downloads,
 * data:/blob: images for canvas snapshots, and inline style attributes used by the UI DOM builder.
 */
import type { ServerResponse } from 'node:http';

export const CSP_APP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

export const CSP_API = "default-src 'none'; frame-ancestors 'none'";
export const CSP_SVG = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";

export function applySecurityHeaders(res: ServerResponse, kind: 'html' | 'static' | 'api' | 'svg') {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self)');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (kind === 'html') {
    res.setHeader('Content-Security-Policy', CSP_APP);
  } else if (kind === 'api') {
    res.setHeader('Content-Security-Policy', CSP_API);
  } else if (kind === 'svg') {
    res.setHeader('Content-Security-Policy', CSP_SVG);
  }
}
