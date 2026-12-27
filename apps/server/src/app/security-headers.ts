import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Headers set on every response, including raw event streams that bypass `onSend`. */
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
} as const;

/** The policy the served web app runs under. `indexHtml` supplies the inline scripts to allow. */
export function contentSecurityPolicy(indexHtml = ''): string {
  const hashes = Array.from(
    indexHtml.matchAll(/<script>([\s\S]*?)<\/script[^>]*>/gi),
    ([, script]) => {
      // Browsers hash the text after they normalize newlines, so a CRLF checkout must match too.
      const text = script.replace(/\r\n?/g, '\n');
      return ` 'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
    },
  );
  return [
    "default-src 'self'",
    `script-src 'self'${hashes.join('')}`,
    // Toasts, the code editor and maps set styles at runtime. A style hash would disable this.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function registerSecurityHeaders(app: FastifyInstance, webDir?: string): void {
  const csp = contentSecurityPolicy(webDir ? readFileSync(join(webDir, 'index.html'), 'utf8') : '');
  app.addHook('onRequest', async (_request, reply) => {
    reply.headers(SECURITY_HEADERS);
    // Set on the raw response so that hijacked event streams send it as well.
    reply.raw.setHeader('Content-Security-Policy', csp);
  });
}
