import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { initDatabase } from '@aegis/database';
import * as platform from '@aegis/platform';

import { loadEnv } from '../config/env';

import { buildApp } from './app';

vi.mock('@aegis/platform', async importOriginal => {
  const actual = await importOriginal<typeof platform>();
  return { ...actual, createProcessManager: vi.fn(actual.createProcessManager) };
});

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-app-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  vi.unstubAllEnvs();
  vi.mocked(platform.createProcessManager).mockClear();
});

describe('how the app starts DayZ (DSM-00273 AC-7)', () => {
  it.each([
    ['1', true],
    [undefined, false],
  ])('with AEGIS_SERVICE=%s outlives the parent: %s', async (value, outliveParent) => {
    vi.stubEnv('AEGIS_SERVICE', value);

    const db = initDatabase({ dbPath: ':memory:' });
    const app = buildApp({
      config: loadEnv({ DSM_DATA_DIR: dir, LOG_LEVEL: 'silent', NODE_ENV: 'test' }),
      db,
      skipLifecycleReconcile: true,
    });
    await app.close();
    db.close();

    expect(platform.createProcessManager).toHaveBeenCalledWith(process.platform, undefined, {
      outliveParent,
    });
  });
});
