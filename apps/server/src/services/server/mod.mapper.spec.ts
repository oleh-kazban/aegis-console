import { describe, expect, it } from 'vitest';

import type { ServerMod } from '@aegis/database';

import { toServerModDto } from './mod.mapper';

const row: ServerMod = {
  id: '22222222-2222-4222-a222-222222222222',
  serverId: '11111111-1111-4111-a111-111111111111',
  sourceType: 'workshop',
  loadTarget: 'client_server',
  workshopId: '1559212036',
  folderName: '@CF',
  name: 'CF',
  sizeBytes: 1048576,
  remoteUpdatedAt: new Date('2026-11-03T08:00:00.000Z'),
  remoteCheckedAt: new Date('2026-11-03T09:00:00.000Z'),
  syncedWorkshopUpdatedAt: new Date('2026-11-02T08:00:00.000Z'),
  lastSyncedAt: new Date('2026-11-02T09:00:00.000Z'),
  enabled: true,
  loadOrder: 0,
  createdAt: new Date('2026-11-01T12:00:00.000Z'),
  updatedAt: new Date('2026-11-02T15:30:00.000Z'),
};

describe('mod mapper wire JSON (R-DATE-3)', () => {
  it('writes the row dates as the same ISO strings', () => {
    expect(JSON.stringify(toServerModDto(row))).toBe(
      JSON.stringify({
        id: row.id,
        serverId: row.serverId,
        sourceType: 'workshop',
        loadTarget: 'client_server',
        workshopId: '1559212036',
        workshopUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=1559212036',
        folderName: '@CF',
        name: 'CF',
        sizeBytes: 1048576,
        remoteUpdatedAt: '2026-11-03T08:00:00.000Z',
        remoteCheckedAt: '2026-11-03T09:00:00.000Z',
        syncedWorkshopUpdatedAt: '2026-11-02T08:00:00.000Z',
        lastSyncedAt: '2026-11-02T09:00:00.000Z',
        syncStatus: 'update_available',
        enabled: true,
        loadOrder: 0,
        createdAt: '2026-11-01T12:00:00.000Z',
        updatedAt: '2026-11-02T15:30:00.000Z',
      }),
    );
  });

  it('writes null for a date that is not set', () => {
    const dto = toServerModDto({
      ...row,
      remoteUpdatedAt: null,
      remoteCheckedAt: null,
      syncedWorkshopUpdatedAt: null,
      lastSyncedAt: null,
    });

    expect(dto.remoteUpdatedAt).toBeNull();
    expect(dto.remoteCheckedAt).toBeNull();
    expect(dto.syncedWorkshopUpdatedAt).toBeNull();
    expect(dto.lastSyncedAt).toBeNull();
  });
});
