import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { BackgroundTaskItemDto, ServerModDto } from '@aegis/api-contracts';
import { formatTimestamp } from '@aegis/ui';
import { modsUkUA } from '@aegis/web/core/i18n/locales/uk-UA/mods';

import { DEFAULT_MOD_COLUMNS, formatModTimestamp } from './mods.columns';
import { buildModRowMenuOptions, formatByteSize, MOD_COLUMN_REGISTRY } from './mods.table-columns';

const NOW_ISO = '2026-11-10T10:00:00.000Z';

const workshopMod: ServerModDto = {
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
const localMod: ServerModDto = {
  ...workshopMod,
  sourceType: 'local',
  workshopId: null,
  syncStatus: 'local',
};

function build(
  overrides: Partial<Parameters<typeof buildModRowMenuOptions>[0]> = {},
): ReturnType<typeof buildModRowMenuOptions> {
  return buildModRowMenuOptions({
    mod: workshopMod,
    index: 1,
    totalMods: 3,
    isServerLocked: false,
    canReorder: true,
    onEdit: vi.fn(),
    onMarkSynced: vi.fn(),
    onMoveUp: vi.fn(),
    onMoveDown: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  });
}

const byId = (options: ReturnType<typeof build>, id: string) => options.find(o => o.id === id);

describe('formatByteSize', () => {
  it.each([
    [null, '—'],
    [0, '—'],
    [-5, '—'],
    [1024 * 1024, '1.0 MB'],
    [5 * 1024 * 1024, '5.0 MB'],
    [1.5 * 1024 * 1024, '1.5 MB'],
    [1024 * 1024 * 1023, '1023.0 MB'],
    [1024 * 1024 * 1024, '1.00 GB'],
    [2.5 * 1024 * 1024 * 1024, '2.50 GB'],
  ])('formats %s as %s', (bytes, expected) => {
    expect(formatByteSize(bytes)).toBe(expected);
  });
});

describe('buildModRowMenuOptions', () => {
  it('lists edit, mark-synced, move up, move down and delete for a workshop mod', () => {
    expect(build().map(o => o.id)).toEqual([
      'edit',
      'mark-synced',
      'move-up',
      'move-down',
      'delete',
    ]);
  });

  it('omits mark-synced for a local mod', () => {
    expect(build({ mod: localMod }).map(o => o.id)).toEqual([
      'edit',
      'move-up',
      'move-down',
      'delete',
    ]);
  });

  it('uses the expected labels and marks only delete as destructive', () => {
    const options = build();

    expect(options.map(o => o.label)).toEqual([
      'Edit',
      'Mark as synced',
      'Move up',
      'Move down',
      'Delete',
    ]);
    expect(options.filter(o => o.destructive).map(o => o.id)).toEqual(['delete']);
  });

  it('enables everything for an unlocked server in the middle of the list', () => {
    expect(build().every(o => !o.disabled)).toBe(true);
  });

  it('disables edit, mark-synced and delete when the server is locked, not the moves', () => {
    const options = build({ isServerLocked: true });

    expect(byId(options, 'edit')?.disabled).toBe(true);
    expect(byId(options, 'mark-synced')?.disabled).toBe(true);
    expect(byId(options, 'delete')?.disabled).toBe(true);
    expect(byId(options, 'move-up')?.disabled).toBe(false);
    expect(byId(options, 'move-down')?.disabled).toBe(false);
  });

  it('disables move up at index 0 only', () => {
    const options = build({ index: 0 });

    expect(byId(options, 'move-up')?.disabled).toBe(true);
    expect(byId(options, 'move-down')?.disabled).toBe(false);
  });

  it('disables move down at the last index only', () => {
    const options = build({ index: 2, totalMods: 3 });

    expect(byId(options, 'move-down')?.disabled).toBe(true);
    expect(byId(options, 'move-up')?.disabled).toBe(false);
  });

  it('disables both moves when reordering is not allowed, leaving edit and delete enabled', () => {
    const options = build({ canReorder: false });

    expect(byId(options, 'move-up')?.disabled).toBe(true);
    expect(byId(options, 'move-down')?.disabled).toBe(true);
    expect(byId(options, 'edit')?.disabled).toBe(false);
    expect(byId(options, 'delete')?.disabled).toBe(false);
  });

  it('wires each option to its callback', () => {
    const handlers = {
      onEdit: vi.fn(),
      onMarkSynced: vi.fn(),
      onMoveUp: vi.fn(),
      onMoveDown: vi.fn(),
      onDelete: vi.fn(),
    };
    const options = build(handlers);

    byId(options, 'edit')?.onSelect();
    byId(options, 'mark-synced')?.onSelect();
    byId(options, 'move-up')?.onSelect();
    byId(options, 'move-down')?.onSelect();
    byId(options, 'delete')?.onSelect();

    for (const handler of Object.values(handlers)) {
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });
});

describe('MOD_COLUMN_REGISTRY', () => {
  it('defines every default column with the same label', () => {
    for (const col of DEFAULT_MOD_COLUMNS) {
      expect(MOD_COLUMN_REGISTRY[col.id as keyof typeof MOD_COLUMN_REGISTRY].label).toBe(col.label);
    }
  });

  it('maps sortable columns to their sort keys and leaves folder and actions unsortable', () => {
    expect(MOD_COLUMN_REGISTRY.order.sortKey).toBe('order');
    expect(MOD_COLUMN_REGISTRY.mod.sortKey).toBe('name');
    expect(MOD_COLUMN_REGISTRY.syncStatus.sortKey).toBe('syncStatus');
    expect(MOD_COLUMN_REGISTRY.enabled.sortKey).toBe('enabled');
    expect(MOD_COLUMN_REGISTRY.folderName.sortKey).toBeUndefined();
    expect(MOD_COLUMN_REGISTRY.actions.sortKey).toBeUndefined();
  });

  it('pins only the enabled and actions columns on narrow screens (TD-UI-054)', () => {
    const pinned = Object.entries(MOD_COLUMN_REGISTRY)
      .filter(([, def]) => def.cellClassName?.includes('max-md:sticky'))
      .map(([id]) => id);

    expect(pinned).toEqual(['enabled', 'actions']);
    expect(MOD_COLUMN_REGISTRY.enabled.headClassName).toContain('max-md:sticky');
    expect(MOD_COLUMN_REGISTRY.actions.headClassName).toContain('max-md:sticky');
  });

  it('aligns the enabled column center and the actions column right', () => {
    expect(MOD_COLUMN_REGISTRY.enabled.align).toBe('center');
    expect(MOD_COLUMN_REGISTRY.actions.align).toBe('right');
  });
});

describe('syncStatus cell stage tag (UX-5, UX-31)', () => {
  const STARTED = '2026-12-23T10:00:00.000Z';
  const NOW = Date.parse(STARTED) + 80_000;
  const stageItem = (extra: Partial<BackgroundTaskItemDto> = {}): BackgroundTaskItemDto => ({
    modId: workshopMod.id,
    workshopId: '1559212036',
    name: 'CF',
    stage: 'downloading',
    stageStartedAt: STARTED,
    ...extra,
  });

  function renderCell(ctx: {
    mod?: ServerModDto;
    stageItem?: BackgroundTaskItemDto;
    now?: number;
  }) {
    return render(
      <>
        {MOD_COLUMN_REGISTRY.syncStatus.renderCell({
          mod: workshopMod,
          index: 0,
          totalMods: 1,
          isServerLocked: false,
          canReorder: true,
          handleProps: {} as never,
          onToggleEnabled: vi.fn(),
          onEdit: vi.fn(),
          onMarkSynced: vi.fn(),
          onMoveUp: vi.fn(),
          onMoveDown: vi.fn(),
          onDelete: vi.fn(),
          ...ctx,
        })}
      </>,
    );
  }

  it('shows only the most urgent tag in the cell and the other states in its tooltip', () => {
    const { container } = renderCell({
      mod: { ...workshopMod, syncStatus: 'update_available', installStatus: 'broken_link' },
      stageItem: stageItem(),
      now: NOW,
    });

    expect(container.textContent).toBe('Downloading, 1m 20s');
    act(() => {
      container.querySelector('button')?.focus();
    });
    expect(screen.getByRole('tooltip')).toHaveTextContent('Broken link');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Update available');
  });

  const focusTrigger = (container: HTMLElement) => {
    const trigger = container.querySelector('button') as HTMLButtonElement;
    act(() => {
      trigger.focus();
    });
    expect(trigger).toHaveFocus();
    return screen.getByRole('tooltip');
  };
  const outdated: ServerModDto = { ...workshopMod, syncStatus: 'update_available' };

  it('puts a failed stage before a disk problem and the sync status', () => {
    const { container } = renderCell({
      mod: { ...outdated, installStatus: 'missing' },
      stageItem: stageItem({ stage: 'failed' }),
      now: NOW,
    });

    expect(container.textContent).toBe('Failed');
    const tooltip = focusTrigger(container);
    expect(tooltip).toHaveTextContent('Missing on disk');
    expect(tooltip).toHaveTextContent('Update available');
    expect(tooltip).toHaveTextContent('Last checked: never');
  });

  it.each([
    ['missing', 'Missing on disk'],
    ['broken_link', 'Broken link'],
    ['key_missing', 'Missing .bikey'],
    ['real_folder', 'Real folder'],
  ] as const)('puts the disk problem %s before the sync status', (installStatus, text) => {
    const { container } = renderCell({ mod: { ...outdated, installStatus } });

    expect(container.textContent).toBe(text);
    expect(focusTrigger(container)).toHaveTextContent('Update available');
  });

  it('explains a shown real folder tag with its hint', () => {
    renderCell({ mod: { ...workshopMod, installStatus: 'real_folder' } });

    expect(screen.getByText('Real folder').closest('[title]')).toHaveAttribute(
      'title',
      'A real folder exists instead of a link to the Workshop download.',
    );
  });

  it.each([
    ['a done stage', stageItem({ stage: 'done' })],
    ['no stage', undefined],
  ])('shows the sync status for an installed mod with %s', (_name, item) => {
    const { container } = renderCell({
      mod: { ...outdated, installStatus: 'installed' },
      stageItem: item,
    });

    expect(container.textContent).toBe('Update available');
    expect(focusTrigger(container).textContent).toBe('Last checked: never');
  });

  it('skips a done stage and shows the disk problem', () => {
    const { container } = renderCell({
      mod: { ...workshopMod, installStatus: 'broken_link' },
      stageItem: stageItem({ stage: 'done' }),
    });

    expect(container.textContent).toBe('Broken link');
  });

  it('gives a local mod with a disk problem a focusable tooltip with its status', () => {
    const { container } = renderCell({ mod: { ...localMod, installStatus: 'missing' } });

    expect(container.textContent).toBe('Missing on disk');
    expect(focusTrigger(container).textContent).toBe('Local');
  });

  it('keeps the same cell box whatever the state, so the column does not move', () => {
    const boxClass = (ctx: Parameters<typeof renderCell>[0]) =>
      (renderCell(ctx).container.firstElementChild as HTMLElement).className;

    const plain = boxClass({ mod: localMod });

    expect(plain).toMatch(/(^| )w-\d+( |$)/);
    expect(boxClass({ stageItem: stageItem(), now: NOW })).toBe(plain);
    expect(boxClass({ mod: { ...workshopMod, installStatus: 'key_missing' } })).toBe(plain);
  });

  it('shows no stage tag without a running task item', () => {
    const { container } = renderCell({});
    expect(container.textContent).not.toMatch(/Queued|Downloading|Linking|Copying keys|Failed/);
  });

  it('shows the elapsed time on the current mod only', () => {
    renderCell({ stageItem: stageItem(), now: NOW });
    expect(screen.getByText('Downloading, 1m 20s')).toBeInTheDocument();
  });

  it.each([
    ['linking', 'Linking, 1m 20s'],
    ['keys', 'Copying keys, 1m 20s'],
  ] as const)('shows the %s stage of the current mod with its time', (stage, text) => {
    renderCell({ stageItem: stageItem({ stage }), now: NOW });
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('renders a decorative spinner on the current mod: no status region, no Loading text', () => {
    renderCell({ stageItem: stageItem(), now: NOW });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
  });

  it('shows a queued mod without time', () => {
    renderCell({ stageItem: stageItem({ stage: 'queued', stageStartedAt: undefined }), now: NOW });
    expect(screen.getByText('Queued')).toBeInTheDocument();
  });

  it('shows a failed mod without time and with the reason as tooltip', () => {
    renderCell({
      stageItem: stageItem({ stage: 'failed', reason: 'No subscription' }),
      now: NOW,
    });
    const tag = screen.getByText('Failed');
    expect(tag.closest('[title]')).toHaveAttribute('title', 'No subscription');
  });

  it('shows no stage tag for a done mod', () => {
    const { container } = renderCell({ stageItem: stageItem({ stage: 'done' }), now: NOW });
    expect(container.textContent).not.toContain('Done');
  });

  it('shows no percent text on the row', () => {
    const { container } = renderCell({ stageItem: stageItem(), now: NOW });
    expect(container.textContent).not.toContain('%');
  });

  it('reads the clock itself when no time is passed', () => {
    renderCell({ stageItem: stageItem({ stageStartedAt: new Date().toISOString() }) });
    expect(screen.getByText(/^Downloading, \d+s$/)).toBeInTheDocument();
  });
});

describe('date and last checked cells (AC-5)', () => {
  const RECENT = new Date(Date.now() - 2 * 3600_000).toISOString();
  const CHECKED = '2026-12-23T18:40:00.000Z';

  function renderCol(id: 'remoteUpdatedAt' | 'lastSyncedAt' | 'syncStatus', mod: ServerModDto) {
    return render(
      <>
        {MOD_COLUMN_REGISTRY[id].renderCell({
          mod,
          index: 0,
          totalMods: 1,
          isServerLocked: false,
          canReorder: true,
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
  }

  const focus = (el: HTMLElement) => {
    act(() => {
      el.focus();
    });
  };

  it.each(['remoteUpdatedAt', 'lastSyncedAt'] as const)(
    'shows %s as relative time with the exact date in a tooltip',
    id => {
      const mod = { ...workshopMod, remoteUpdatedAt: RECENT, lastSyncedAt: RECENT };
      renderCol(id, mod);
      const cell = screen.getByText(formatTimestamp(RECENT));
      expect(cell).toHaveTextContent(/2/);
      focus(cell);
      expect(screen.getByRole('tooltip')).toHaveTextContent(formatModTimestamp(RECENT));
    },
  );

  it.each(['remoteUpdatedAt', 'lastSyncedAt'] as const)(
    'shows a dash and no tooltip for a null %s',
    id => {
      const mod = { ...workshopMod, remoteUpdatedAt: null, lastSyncedAt: null };
      const { container } = renderCol(id, mod);
      expect(container).toHaveTextContent('—');
      const el = container.querySelector<HTMLElement>('span');
      if (el) focus(el);
      expect(screen.queryByRole('tooltip')).toBeNull();
    },
  );

  it('shows "Last checked" with the exact date as the workshop status tooltip', () => {
    const { container } = renderCol('syncStatus', { ...workshopMod, remoteCheckedAt: CHECKED });
    focus(container.querySelector('button') as HTMLButtonElement);
    expect(screen.getByRole('tooltip')).toHaveTextContent(
      `Last checked: ${formatModTimestamp(CHECKED)}`,
    );
  });

  it('shows "Last checked: never" when a workshop mod was never checked', () => {
    const { container } = renderCol('syncStatus', { ...workshopMod, remoteCheckedAt: null });
    focus(container.querySelector('button') as HTMLButtonElement);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Last checked: never');
  });

  it('gives a local mod status no last checked tooltip', () => {
    const { container } = renderCol('syncStatus', localMod);
    expect(container.querySelector('button')).toBeNull();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('labels the last synced column "Last installed"', () => {
    expect(MOD_COLUMN_REGISTRY.lastSyncedAt.label).toBe('Last installed');
  });

  it('labels the last synced column "Остання інсталяція" in uk-UA', () => {
    expect(modsUkUA.columns.lastSyncedAt).toBe('Остання інсталяція');
  });
});
