import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { updateSteamSettingsSchema } from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, steamSettings } from '@aegis/database';

import type { SteamPathService } from './steam-path.service';
import { SteamSettingsService } from './steam-settings.service';

// AC-1: a PATCH body with surrounding whitespace is stored and returned trimmed.

const PATHS = {
  steamCmdPath: '/opt/dayz-x/steamcmd.sh',
  steamWorkshopPath: '/opt/dayz-x/workshop',
  steamMetaPath: '/opt/dayz-x/meta',
} as const;

describe('SteamSettingsService path whitespace', () => {
  let dbInstance: DatabaseInstance;

  beforeEach(() => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
  });

  afterEach(() => {
    dbInstance.close();
  });

  const build = () =>
    new SteamSettingsService({
      db: dbInstance.db,
      hub: { broadcast: vi.fn() },
      pathService: {
        validateSteamCmdPath: vi.fn().mockResolvedValue({ valid: true }),
        validateStoragePath: vi.fn().mockResolvedValue({ valid: true }),
        getVolumeCapacity: vi.fn().mockResolvedValue(null),
      } as unknown as SteamPathService,
      runner: {} as never,
    });

  it.each(Object.entries(PATHS))('stores and returns %s trimmed', async (field, value) => {
    const body = updateSteamSettingsSchema.parse({ [field]: ` ${value}\u00a0` });

    const dto = await build().update(body);

    const row = dbInstance.db
      .select()
      .from(steamSettings)
      .where(eq(steamSettings.id, 'default'))
      .get();
    expect(dto[field as keyof typeof PATHS]).toBe(value);
    expect(row?.[field as keyof typeof PATHS]).toBe(value);
  });
});
