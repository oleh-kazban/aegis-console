import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../app/app';

import { loadEnv } from './env';
import { defaultWebDir, resolveWebDir } from './web-dir';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'aegis-web-dir-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A folder under the temporary root that looks like a web build. */
function webBuild(...segments: string[]): string {
  const dir = path.join(root, ...segments);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
  return dir;
}

const config = (env: Record<string, string>) => loadEnv(env);

describe('defaultWebDir (NFR-5)', () => {
  it('is the web folder next to the server build, whatever the working directory is', () => {
    const bundle = pathToFileURL(path.join(root, 'dist', 'apps', 'server', 'main.js')).href;

    expect(defaultWebDir(bundle)).toBe(path.join(root, 'dist', 'apps', 'web'));
  });
});

describe('resolveWebDir: when web serving is on', () => {
  it('uses the built folder in production when DSM_WEB_DIR is empty', () => {
    const built = webBuild('built');

    const result = resolveWebDir(
      config({ NODE_ENV: 'production', DSM_WEB_DIR: '' }),
      path.join(root, 'data'),
      built,
    );

    expect(result).toBe(built);
  });

  it.each(['development', 'test', 'production'])('uses DSM_WEB_DIR in %s', NODE_ENV => {
    const chosen = webBuild('chosen');
    const built = webBuild('built');

    const result = resolveWebDir(
      config({ NODE_ENV, DSM_WEB_DIR: chosen }),
      path.join(root, 'data'),
      built,
    );

    expect(result).toBe(chosen);
  });

  it.each(['development', 'test'])(
    'is off in %s without DSM_WEB_DIR, even when the web app is built (AC-12)',
    NODE_ENV => {
      const built = webBuild('built');

      expect(resolveWebDir(config({ NODE_ENV }), path.join(root, 'data'), built)).toBeUndefined();
    },
  );
});

describe('resolveWebDir: a folder without a web build (AC-10)', () => {
  const failure = (dir: string) => () =>
    resolveWebDir(config({ DSM_WEB_DIR: dir }), path.join(root, 'data'));

  const notFound = (dir: string) =>
    `Web app not found: no index.html in ${dir}. Build the web app or set DSM_WEB_DIR.`;

  it('fails for a folder that does not exist', () => {
    const missing = path.join(root, 'missing');

    expect(failure(missing)).toThrow(notFound(missing));
  });

  it('fails for a folder without index.html', () => {
    const empty = path.join(root, 'empty');
    mkdirSync(empty);

    expect(failure(empty)).toThrow(notFound(empty));
  });

  it('fails when index.html is a folder', () => {
    const odd = path.join(root, 'odd');
    mkdirSync(path.join(odd, 'index.html'), { recursive: true });

    expect(failure(odd)).toThrow(notFound(odd));
  });

  it('fails a production start when the built folder is missing', () => {
    const missing = path.join(root, 'dist', 'apps', 'web');

    expect(() =>
      resolveWebDir(config({ NODE_ENV: 'production' }), path.join(root, 'data'), missing),
    ).toThrow(missing);
  });
});

describe('resolveWebDir: web folder and data folder overlap (AC-11)', () => {
  const resolve = (web: string, data: string) => () =>
    resolveWebDir(config({ DSM_WEB_DIR: web }), data);

  const refusal = (web: string, data: string) =>
    `DSM_WEB_DIR (${web}) and DSM_DATA_DIR (${data}) must not be the same folder or inside one another.`;

  it('fails when both are the same folder', () => {
    const web = webBuild('web');

    expect(resolve(web, web)).toThrow(refusal(web, web));
  });

  it('fails when the data folder lies inside the web folder and does not exist yet', () => {
    const web = webBuild('web');

    const data = path.join(web, 'data');

    expect(resolve(web, data)).toThrow(refusal(web, data));
  });

  it('fails when the data folder has a name that starts with two dots inside the web folder', () => {
    const web = webBuild('web');

    const data = path.join(web, '..data');

    expect(resolve(web, data)).toThrow(refusal(web, data));
  });

  it('fails when the web folder lies inside the data folder', () => {
    const web = webBuild('data', 'web');

    const data = path.join(root, 'data');

    expect(resolve(web, data)).toThrow(refusal(web, data));
  });

  it('fails when a link makes the web folder the data folder', () => {
    const data = webBuild('data');
    const link = path.join(root, 'link');
    symlinkSync(data, link, 'junction');

    expect(resolve(link, data)).toThrow(refusal(link, data));
  });

  it.each([['data'], [path.join('not', 'yet', 'data')]])(
    'fails when the missing data folder %s goes through a link into the web folder',
    missing => {
      const web = webBuild('web');
      const link = path.join(root, 'link');
      symlinkSync(web, link, 'junction');
      const data = path.join(link, missing);

      expect(resolve(web, data)).toThrow(refusal(web, data));
    },
  );

  it('accepts a sibling data folder whose name starts with the web folder name', () => {
    const web = webBuild('web');

    expect(resolve(web, path.join(root, 'web-data'))()).toBe(web);
  });
});

describe('buildApp with a refused web folder (AC-10, AC-11)', () => {
  const start = (web: string, data: string) => () =>
    buildApp({
      config: config({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
        DSM_WEB_DIR: web,
        DSM_DATA_DIR: data,
      }),
    });

  it('fails the start for a missing web build and creates no data folder', () => {
    const data = path.join(root, 'data');

    expect(start(path.join(root, 'missing'), data)).toThrow('DSM_WEB_DIR');
    expect(existsSync(data)).toBe(false);
  });

  it('fails the start when the data folder is inside the web folder', () => {
    const web = webBuild('web');
    const data = path.join(web, 'data');

    expect(start(web, data)).toThrow('DSM_DATA_DIR');
    expect(existsSync(data)).toBe(false);
  });
});
