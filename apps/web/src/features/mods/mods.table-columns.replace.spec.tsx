import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ServerModDto } from '@aegis/api-contracts';

import { buildModRowMenuOptions, MOD_COLUMN_REGISTRY } from './mods.table-columns';

const NOW_ISO = '2026-12-23T10:00:00.000Z';

const base: ServerModDto = {
  id: 'mod-1',
  serverId: 'server-1',
  sourceType: 'workshop',
  loadTarget: 'client_server',
  workshopId: '1559212036',
  workshopUrl: null,
  folderName: '@CF',
  name: 'CF',
  sizeBytes: 1024,
  remoteUpdatedAt: NOW_ISO,
  remoteCheckedAt: null,
  syncedWorkshopUpdatedAt: NOW_ISO,
  lastSyncedAt: NOW_ISO,
  syncStatus: 'up_to_date',
  enabled: true,
  loadOrder: 0,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};
const realFolderMod: ServerModDto = { ...base, installStatus: 'real_folder' };

function build(
  overrides: Partial<Parameters<typeof buildModRowMenuOptions>[0]> = {},
): ReturnType<typeof buildModRowMenuOptions> {
  return buildModRowMenuOptions({
    mod: realFolderMod,
    index: 0,
    totalMods: 1,
    isServerLocked: false,
    canReorder: false,
    onEdit: vi.fn(),
    onMarkSynced: vi.fn(),
    onReplaceRealFolder: vi.fn(),
    onMoveUp: vi.fn(),
    onMoveDown: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  });
}

const replaceOption = (options: ReturnType<typeof build>) =>
  options.find(o => o.id === 'replace-real-folder');

describe('buildModRowMenuOptions replace action', () => {
  it('offers the action for a Workshop mod with a real folder', () => {
    const option = replaceOption(build());

    expect(option?.label).toBe('Back up and replace...');
    expect(option?.disabled).toBe(false);
  });

  it('places the action after verify and before mark-synced', () => {
    const ids = build({ onDownload: vi.fn(), onVerify: vi.fn() }).map(o => o.id);

    expect(ids.indexOf('replace-real-folder')).toBe(ids.indexOf('verify') + 1);
    expect(ids.indexOf('mark-synced')).toBe(ids.indexOf('replace-real-folder') + 1);
  });

  it.each(['installed', 'missing', 'broken_link', 'key_missing', undefined] as const)(
    'omits the action when the install status is %s',
    installStatus => {
      expect(replaceOption(build({ mod: { ...base, installStatus } }))).toBeUndefined();
    },
  );

  it('omits the action for a local mod', () => {
    const local: ServerModDto = {
      ...realFolderMod,
      sourceType: 'local',
      workshopId: null,
      syncStatus: 'local',
    };

    expect(replaceOption(build({ mod: local }))).toBeUndefined();
  });

  it('omits the action without a handler', () => {
    expect(replaceOption(build({ onReplaceRealFolder: undefined }))).toBeUndefined();
  });

  it('disables the action while the server is locked or a task is busy', () => {
    expect(replaceOption(build({ isServerLocked: true }))?.disabled).toBe(true);
    expect(replaceOption(build({ isReplaceDisabled: true }))?.disabled).toBe(true);
  });

  it('runs the handler on select', () => {
    const onReplaceRealFolder = vi.fn();

    replaceOption(build({ onReplaceRealFolder }))?.onSelect?.();

    expect(onReplaceRealFolder).toHaveBeenCalledTimes(1);
  });
});

describe('syncStatus cell real folder tag', () => {
  it('shows a Real folder tag with its hint for a real_folder mod', () => {
    render(
      <>
        {MOD_COLUMN_REGISTRY.syncStatus.renderCell({
          mod: realFolderMod,
          index: 0,
          totalMods: 1,
          isServerLocked: false,
          canReorder: false,
          handleProps: {} as never,
          onToggleEnabled: vi.fn(),
          onEdit: vi.fn(),
          onMarkSynced: vi.fn(),
          onMoveUp: vi.fn(),
          onMoveDown: vi.fn(),
          onDelete: vi.fn(),
        })}
      </>,
    );

    expect(screen.getByText('Real folder')).toBeInTheDocument();
    expect(
      screen.getByTitle('A real folder exists instead of a link to the Workshop download.'),
    ).toBeInTheDocument();
  });
});
