// `aegis.conf` in the package root: the settings shared by the service, a console start and the
// `aegis` commands (DSM-00273).
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { envSchema } from './env';

export const CONFIG_FILE_NAME = 'aegis.conf';

export const CONFIG_KEYS = [
  'PORT',
  'HOST',
  'CORS_ORIGIN',
  'LOG_LEVEL',
  'SESSION_SECRET',
  'DSM_DATA_DIR',
  'DSM_WEB_DIR',
  'TRUST_PROXY',
  'DSM_SERVER_READY_POLL_MS',
  'DSM_SERVER_POLL_INTERVAL_MS',
  'DSM_SERVER_STOP_TIMEOUT_MS',
  'STEAM_VAULT_KEY',
  'DSM_VAULT_KEY',
] as const;

type Env = Record<string, string | undefined>;

export const PATH_KEYS: ReadonlySet<string> = new Set(['DSM_DATA_DIR', 'DSM_WEB_DIR']);

/** The package folder: the entry point is `app/server/main.js` inside it. */
export function packageRoot(entry = process.argv[1] ?? ''): string {
  return path.resolve(path.dirname(entry), '..', '..');
}

/** The setting of one line, or what is wrong with it. An error never holds the value. */
function parseLine(line: string): { key: string; value: string } | { error: string } {
  const at = line.indexOf('=');
  if (at < 1) return { error: 'expected KEY=value' };
  const key = line.slice(0, at).trim();
  if (!(CONFIG_KEYS as readonly string[]).includes(key)) {
    // Anything else before the `=` may be part of a secret, as in `STEAM_VAULT_KEY: abc=`.
    return { error: /^[A-Z_]+$/.test(key) ? `unknown setting ${key}` : 'unknown setting' };
  }
  const value = line.slice(at + 1).trim();
  // The vault keys have no schema: any text is a key. Zod's message may echo the input.
  const schema = envSchema.shape[key as keyof typeof envSchema.shape];
  if (value && schema && !schema.safeParse(value).success) {
    return { error: `invalid value for ${key}` };
  }
  return { key, value };
}

/** The settings of the file; none when there is no file. Errors never hold a value. */
export function readConfigFile(root: string): Record<string, string> {
  const file = path.join(root, CONFIG_FILE_NAME);
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error(`cannot read ${file}. Run from an administrator shell.`, { cause: error });
  }

  const values: Record<string, string> = {};
  const seen = new Set<string>();
  for (const [index, raw] of text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .entries()) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const problem = (reason: string) => new Error(`${file} line ${index + 1}: ${reason}`);
    const parsed = parseLine(line);
    if ('error' in parsed) throw problem(parsed.error);
    const { key, value } = parsed;
    if (seen.has(key)) throw problem(`duplicate setting ${key}`);
    seen.add(key);
    if (value === '') continue;
    values[key] = PATH_KEYS.has(key) ? path.resolve(root, value) : value;
  }
  return values;
}

/** The settings of a package: non-blank environment over the file over the default. */
export function packageEnv(env: Env, root: string): Env {
  const merged: Env = {
    DSM_DATA_DIR: path.join(root, 'manager-data'),
    ...readConfigFile(root),
  };
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || value.trim() === '') continue;
    // Windows names ignore case, so `Port` there must override `PORT` of the file.
    const upper = name.toUpperCase();
    const setting =
      process.platform === 'win32' && (CONFIG_KEYS as readonly string[]).includes(upper);
    merged[setting ? upper : name] = value;
  }
  return merged;
}
