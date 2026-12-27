import { existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { EnvConfig } from './env';

/** The web build next to the server bundle: `dist/apps/web` for `dist/apps/server/main.js`. */
export function defaultWebDir(moduleUrl: string): string {
  return fileURLToPath(new URL('../web', moduleUrl));
}

// A folder that does not exist yet (the data folder on a first start) can still sit behind a link.
function realPath(dir: string): string {
  if (existsSync(dir)) return realpathSync.native(dir);
  const parent = path.dirname(dir);
  return parent === dir ? dir : path.join(realPath(parent), path.basename(dir));
}

function isSameOrInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * The folder of the web app to serve, or `undefined` when web serving is off. Throws when the
 * folder has no `index.html`, or when serving it could expose the data folder.
 */
export function resolveWebDir(
  config: EnvConfig,
  dataDir: string,
  builtDir: string = defaultWebDir(import.meta.url),
): string | undefined {
  const webDir = config.DSM_WEB_DIR ?? (config.NODE_ENV === 'production' ? builtDir : undefined);
  if (!webDir) return undefined;

  const index = path.join(webDir, 'index.html');
  if (!existsSync(index) || !statSync(index).isFile()) {
    throw new Error(
      `Web app not found: no index.html in ${webDir}. Build the web app or set DSM_WEB_DIR.`,
    );
  }

  const web = realPath(webDir);
  const data = realPath(dataDir);
  if (isSameOrInside(web, data) || isSameOrInside(data, web)) {
    throw new Error(
      `DSM_WEB_DIR (${webDir}) and DSM_DATA_DIR (${dataDir}) must not be the same folder or inside one another.`,
    );
  }
  return webDir;
}
