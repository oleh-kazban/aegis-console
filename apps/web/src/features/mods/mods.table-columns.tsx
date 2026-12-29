import type { ReactNode } from 'react';

import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderSync,
  GripVertical,
  Pencil,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

import {
  type BackgroundTaskItemDto,
  MOD_SOURCE_TYPE,
  type ServerModDto,
} from '@aegis/api-contracts';
import {
  DotsFloatingMenu,
  type DotsFloatingMenuOption,
  formatTimestamp,
  type TableAlign,
  Tag,
  Toggle,
  Tooltip,
  type useSortableList,
} from '@aegis/ui';
import { i18n } from '@aegis/web/core/i18n';
import { PINNED_CELL, PINNED_HEAD, PINNED_MENU } from '@aegis/web/core/table-columns';

import { SyncStatusCell } from './components/SyncStatusCell';
import {
  formatModTimestamp,
  getTargetLabel,
  type ModColumnId,
  type ModSortKey,
} from './mods.columns';

/** Relative time with the exact date in a keyboard-reachable tooltip; computed at render. */
function renderRelativeDate(value: string | null): ReactNode {
  const className = 'font-mono text-xs whitespace-nowrap text-[var(--color-text-secondary)]';
  if (value === null) return <span className={className}>—</span>;
  return (
    <Tooltip content={formatModTimestamp(value)}>
      <button type="button" className={`cursor-default ${className}`}>
        {formatTimestamp(value)}
      </button>
    </Tooltip>
  );
}

export type SortableItemProps = ReturnType<
  typeof useSortableList<ServerModDto>
>['getItemProps'] extends (id: string) => infer R
  ? R
  : never;

export type SortableHandleProps = ReturnType<
  typeof useSortableList<ServerModDto>
>['getHandleProps'] extends (id: string) => infer R
  ? R
  : never;

export function formatByteSize(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    return i18n.t('mods.size.gigabytes', { value: (mb / 1024).toFixed(2) });
  }
  return i18n.t('mods.size.megabytes', { value: mb.toFixed(1) });
}

export function buildModRowMenuOptions(params: {
  mod: ServerModDto;
  index: number;
  totalMods: number;
  isServerLocked: boolean;
  isWorkshopReady?: boolean;
  isReplaceDisabled?: boolean;
  canReorder: boolean;
  onEdit: () => void;
  onMarkSynced: () => void;
  onDownload?: () => void;
  onVerify?: () => void;
  onReplaceRealFolder?: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}): DotsFloatingMenuOption[] {
  const {
    mod,
    index,
    totalMods,
    isServerLocked,
    isWorkshopReady = false,
    isReplaceDisabled = isServerLocked,
    canReorder,
    onEdit,
    onMarkSynced,
    onDownload,
    onVerify,
    onReplaceRealFolder,
    onMoveUp,
    onMoveDown,
    onDelete,
  } = params;

  const options: DotsFloatingMenuOption[] = [
    {
      id: 'edit',
      label: i18n.t('common.actions.edit'),
      icon: <Pencil className="w-3.5 h-3.5" />,
      disabled: isServerLocked,
      onSelect: onEdit,
    },
  ];

  if (mod.sourceType === MOD_SOURCE_TYPE.WORKSHOP) {
    if (onDownload) {
      options.push({
        id: 'download',
        label: i18n.t('mods.sync.downloadAction'),
        icon: <Download className="w-3.5 h-3.5" />,
        disabled: isServerLocked || !isWorkshopReady,
        onSelect: onDownload,
      });
    }
    if (onVerify) {
      options.push({
        id: 'verify',
        label: i18n.t('mods.sync.verifyAction'),
        icon: <ShieldCheck className="w-3.5 h-3.5" />,
        disabled: isServerLocked || !isWorkshopReady,
        onSelect: onVerify,
      });
    }
    if (onReplaceRealFolder && mod.installStatus === 'real_folder') {
      options.push({
        id: 'replace-real-folder',
        label: i18n.t('mods.replace.menuAction'),
        icon: <FolderSync className="w-3.5 h-3.5" />,
        disabled: isServerLocked || isReplaceDisabled,
        onSelect: onReplaceRealFolder,
      });
    }
    options.push({
      id: 'mark-synced',
      label: i18n.t('mods.table.markSynced'),
      icon: <CheckCircle2 className="w-3.5 h-3.5" />,
      disabled: isServerLocked,
      onSelect: onMarkSynced,
    });
  }

  options.push(
    {
      id: 'move-up',
      label: i18n.t('mods.table.moveUp'),
      icon: <ArrowUp className="w-3.5 h-3.5" />,
      disabled: !canReorder || index === 0,
      onSelect: onMoveUp,
    },
    {
      id: 'move-down',
      label: i18n.t('mods.table.moveDown'),
      icon: <ArrowDown className="w-3.5 h-3.5" />,
      disabled: !canReorder || index >= totalMods - 1,
      onSelect: onMoveDown,
    },
    {
      id: 'delete',
      label: i18n.t('common.actions.delete'),
      icon: <Trash2 className="w-3.5 h-3.5" />,
      destructive: true,
      disabled: isServerLocked,
      onSelect: onDelete,
    },
  );

  return options;
}

export interface ModCellContext {
  mod: ServerModDto;
  index: number;
  totalMods: number;
  isServerLocked: boolean;
  isWorkshopReady?: boolean;
  isReplaceDisabled?: boolean;
  canReorder: boolean;
  /** This mod's entry in the running task, if any. */
  stageItem?: BackgroundTaskItemDto;
  now?: number;
  handleProps: SortableHandleProps;
  onToggleEnabled: (enabled: boolean) => void;
  onEdit: () => void;
  onMarkSynced: () => void;
  onDownload?: () => void;
  onVerify?: () => void;
  onReplaceRealFolder?: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}

interface ModColumnDefinition {
  label: string;
  sortKey?: ModSortKey;
  align?: TableAlign;
  headClassName?: string;
  cellClassName?: string;
  renderCell: (ctx: ModCellContext) => ReactNode;
}

export const MOD_COLUMN_REGISTRY: Record<ModColumnId, ModColumnDefinition> = {
  order: {
    get label() {
      return i18n.t('mods.columns.order');
    },
    sortKey: 'order',
    renderCell: ({ mod, canReorder, handleProps }) => (
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={i18n.t('mods.table.reorder', { name: mod.name })}
          disabled={!canReorder}
          {...handleProps}
          className={`p-1 rounded text-[var(--color-text-muted)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-primary)] ${
            canReorder
              ? 'cursor-grab hover:text-[var(--color-text-main)]'
              : 'cursor-not-allowed opacity-40'
          }`}
        >
          <GripVertical className="w-4 h-4" />
        </button>
        <span className="font-mono text-xs whitespace-nowrap text-[var(--color-text-muted)]">
          #{mod.loadOrder + 1}
        </span>
      </div>
    ),
  },
  mod: {
    get label() {
      return i18n.t('mods.columns.mod');
    },
    sortKey: 'name',
    renderCell: ({ mod }) => (
      <div className="space-y-0.5">
        <div className="font-semibold text-[var(--color-text-main)]">{mod.name}</div>
        {mod.workshopUrl && mod.workshopId ? (
          <a
            href={mod.workshopUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 whitespace-nowrap text-caption font-mono text-[var(--color-primary)] hover:underline"
          >
            {i18n.t('mods.table.workshopLink', { id: mod.workshopId })}
            <ExternalLink className="w-3 h-3 shrink-0" />
          </a>
        ) : (
          <span className="text-caption text-[var(--color-text-muted)]">
            {i18n.t('mods.table.localMod')}
          </span>
        )}
      </div>
    ),
  },
  folderName: {
    get label() {
      return i18n.t('mods.columns.folderName');
    },
    renderCell: ({ mod }) =>
      mod.folderName ? (
        <code className="font-mono text-xs text-[var(--color-text-main)]">{mod.folderName}</code>
      ) : (
        <span className="text-xs italic text-[var(--color-status-warning)]">
          {i18n.t('mods.table.missingFolder')}
        </span>
      ),
  },
  loadTarget: {
    get label() {
      return i18n.t('mods.columns.loadTarget');
    },
    sortKey: 'loadTarget',
    renderCell: ({ mod }) => {
      const targetTag = getTargetLabel(mod.loadTarget);
      return (
        <Tag variant="subtle" color={targetTag.color}>
          {targetTag.label}
        </Tag>
      );
    },
  },
  sizeBytes: {
    get label() {
      return i18n.t('mods.columns.sizeBytes');
    },
    sortKey: 'sizeBytes',
    renderCell: ({ mod }) => (
      <span className="font-mono text-xs whitespace-nowrap text-[var(--color-text-secondary)]">
        {formatByteSize(mod.sizeBytes)}
      </span>
    ),
  },
  syncStatus: {
    get label() {
      return i18n.t('mods.columns.syncStatus');
    },
    sortKey: 'syncStatus',
    renderCell: ({ mod, stageItem, now = Date.now() }) => (
      <SyncStatusCell mod={mod} stageItem={stageItem} now={now} />
    ),
  },
  remoteUpdatedAt: {
    get label() {
      return i18n.t('mods.columns.remoteUpdatedAt');
    },
    sortKey: 'remoteUpdatedAt',
    renderCell: ({ mod }) => renderRelativeDate(mod.remoteUpdatedAt),
  },
  lastSyncedAt: {
    get label() {
      return i18n.t('mods.columns.lastSyncedAt');
    },
    sortKey: 'lastSyncedAt',
    renderCell: ({ mod }) => renderRelativeDate(mod.lastSyncedAt),
  },
  createdAt: {
    get label() {
      return i18n.t('mods.columns.createdAt');
    },
    sortKey: 'createdAt',
    renderCell: ({ mod }) => (
      <span className="font-mono text-xs whitespace-nowrap text-[var(--color-text-secondary)]">
        {formatModTimestamp(mod.createdAt)}
      </span>
    ),
  },
  enabled: {
    get label() {
      return i18n.t('mods.columns.enabled');
    },
    sortKey: 'enabled',
    align: 'center',
    headClassName: `w-20 whitespace-nowrap max-md:right-14 max-md:px-2 ${PINNED_HEAD}`,
    cellClassName: `w-20 whitespace-nowrap max-md:right-14 max-md:px-2 ${PINNED_CELL}`,
    renderCell: ({ mod, isServerLocked, onToggleEnabled }) => (
      <Toggle
        checked={mod.enabled}
        disabled={isServerLocked}
        aria-label={i18n.t('mods.table.enable', { name: mod.name })}
        onChange={e => onToggleEnabled(e.target.checked)}
      />
    ),
  },
  actions: {
    get label() {
      return i18n.t('mods.columns.actions');
    },
    align: 'right',
    // The header text would widen the column, so on phones only screen readers get it.
    headClassName: `${PINNED_MENU} ${PINNED_HEAD} max-md:[&_span]:sr-only`,
    cellClassName: `${PINNED_MENU} ${PINNED_CELL}`,
    renderCell: ({
      mod,
      index,
      totalMods,
      isServerLocked,
      isWorkshopReady,
      isReplaceDisabled,
      canReorder,
      onEdit,
      onMarkSynced,
      onDownload,
      onVerify,
      onReplaceRealFolder,
      onMoveUp,
      onMoveDown,
      onDelete,
    }) => (
      <DotsFloatingMenu
        ariaLabel={i18n.t('mods.table.actions', { name: mod.name })}
        options={buildModRowMenuOptions({
          mod,
          index,
          totalMods,
          isServerLocked,
          isWorkshopReady,
          isReplaceDisabled,
          canReorder,
          onEdit,
          onMarkSynced,
          onDownload,
          onVerify,
          onReplaceRealFolder,
          onMoveUp,
          onMoveDown,
          onDelete,
        })}
      />
    ),
  },
};
