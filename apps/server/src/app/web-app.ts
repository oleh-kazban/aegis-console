import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import path from 'node:path';

/** Serves the built web app. Unknown paths stay with the app's not-found handler. */
export function registerWebApp(app: FastifyInstance, webDir: string): void {
  app.register(fastifyStatic, {
    root: webDir,
    // One route per file found at start, so a request path never becomes a file path.
    wildcard: false,
    cacheControl: false,
    // A Range header would otherwise end in a 416 that the error handler reports as a 500.
    acceptRanges: false,
    setHeaders: (reply, filePath) => {
      // Only the build's hashed files sit directly in `assets/`; their names change with content.
      const hashed = path.relative(webDir, path.dirname(filePath)) === 'assets';
      reply.header('cache-control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
}

/** Whether an unmatched request is a page of the web app, so it gets `index.html`. */
export function isAppRoute(method: string, url: string): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false;
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.split('?', 1)[0] ?? '');
  } catch {
    return false;
  }
  const normalized = path.posix.normalize(pathname.replaceAll('\\', '/')).toLowerCase();
  return !/^\/(api(\/|$)|assets\/)/.test(normalized);
}
