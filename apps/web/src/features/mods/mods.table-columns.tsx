import type { ReactNode } from 'react';

import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  GripVertical,
  Pencil,
  Trash2,
} from 'lucide-react';

import { MOD_SOURCE_TYPE, type ServerModDto } from '@aegis/api-contracts';
import {
  DotsFloatingMenu,
  type DotsFloatingMenuOption,
  StatusTag,
  type TableAlign,
  Tag,
  Toggle,
  type useSortableList,
} from '@aegis/ui';

import {
  formatModTimestamp,
  getSyncBadgeProps,
  getTargetLabel,
  type ModColumnId,
  type ModSortKey,
} from './mods.columns';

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
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(1)} MB`;
}

export function buildModRowMenuOptions(params: {
  mod: ServerModDto;
  index: number;
  totalMods: number;
  isServerLocked: boolean;
  canReorder: boolean;
  onEdit: () => void;
  onMarkSynced: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}): DotsFloatingMenuOption[] {
  const {
    mod,
    index,
    totalMods,
    isServerLocked,
    canReorder,
    onEdit,
    onMarkSynced,
    onMoveUp,
    onMoveDown,
    onDelete,
  } = params;

  const options: DotsFloatingMenuOption[] = [
    {
      id: 'edit',
      label: 'Edit',
      icon: <Pencil className="w-3.5 h-3.5" />,
      disabled: isServerLocked,
      onSelect: onEdit,
    },
  ];

  if (mod.sourceType === MOD_SOURCE_TYPE.WORKSHOP) {
    options.push({
      id: 'mark-synced',
      label: 'Mark as synced',
      icon: <CheckCircle2 className="w-3.5 h-3.5" />,
      disabled: isServerLocked,
      onSelect: onMarkSynced,
    });
  }

  options.push(
    {
      id: 'move-up',
      label: 'Move up',
      icon: <ArrowUp className="w-3.5 h-3.5" />,
      disabled: !canReorder || index === 0,
      onSelect: onMoveUp,
    },
    {
      id: 'move-down',
      label: 'Move down',
      icon: <ArrowDown className="w-3.5 h-3.5" />,
      disabled: !canReorder || index >= totalMods - 1,
      onSelect: onMoveDown,
    },
    {
      id: 'delete',
      label: 'Delete',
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
  canReorder: boolean;
  handleProps: SortableHandleProps;
  onToggleEnabled: (enabled: boolean) => void;
  onEdit: () => void;
  onMarkSynced: () => void;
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
    label: 'Order',
    sortKey: 'order',
    renderCell: ({ mod, canReorder, handleProps }) => (
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Reorder ${mod.name}`}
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
    label: 'Mod',
    sortKey: 'name',
    renderCell: ({ mod }) => (
      <div className="space-y-0.5">
        <div className="font-semibold text-[var(--color-text-main)]">{mod.name}</div>
        {mod.workshopUrl && mod.workshopId ? (
          <a
            href={mod.workshopUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-mono text-[var(--color-primary)] hover:underline"
          >
            Workshop #{mod.workshopId}
            <ExternalLink className="w-3 h-3 shrink-0" />
          </a>
        ) : (
          <span className="text-[11px] text-[var(--color-text-muted)]">Local directory mod</span>
        )}
      </div>
    ),
  },
  folderName: {
    label: '@Folder',
    renderCell: ({ mod }) =>
      mod.folderName ? (
        <code className="font-mono text-xs text-[var(--color-text-main)]">{mod.folderName}</code>
      ) : (
        <span className="text-xs italic text-[var(--color-status-warning)]">Missing @folder</span>
      ),
  },
  loadTarget: {
    label: 'Target',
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
    label: 'Size',
    sortKey: 'sizeBytes',
    renderCell: ({ mod }) => (
      <span className="font-mono text-xs whitespace-nowrap text-[var(--color-text-secondary)]">
        {formatByteSize(mod.sizeBytes)}
      </span>
    ),
  },
  syncStatus: {
    label: 'Sync Status',
    sortKey: 'syncStatus',
    renderCell: ({ mod }) => {
      const badge = getSyncBadgeProps(mod.syncStatus);
      return <StatusTag status={badge.status} label={badge.label} />;
    },
  },
  remoteUpdatedAt: {
    label: 'Workshop Updated',
    sortKey: 'remoteUpdatedAt',
    renderCell: ({ mod }) => (
      <span className="font-mono text-xs whitespace-nowrap text-[var(--color-text-secondary)]">
        {formatModTimestamp(mod.remoteUpdatedAt)}
      </span>
    ),
  },
  lastSyncedAt: {
    label: 'Last Synced',
    sortKey: 'lastSyncedAt',
    renderCell: ({ mod }) => (
      <span className="font-mono text-xs whitespace-nowrap text-[var(--color-text-secondary)]">
        {formatModTimestamp(mod.lastSyncedAt)}
      </span>
    ),
  },
  createdAt: {
    label: 'Added',
    sortKey: 'createdAt',
    renderCell: ({ mod }) => (
      <span className="font-mono text-xs whitespace-nowrap text-[var(--color-text-secondary)]">
        {formatModTimestamp(mod.createdAt)}
      </span>
    ),
  },
  enabled: {
    label: 'Enabled',
    sortKey: 'enabled',
    align: 'center',
    headClassName: 'w-20 whitespace-nowrap',
    cellClassName: 'w-20 whitespace-nowrap',
    renderCell: ({ mod, isServerLocked, onToggleEnabled }) => (
      <Toggle
        checked={mod.enabled}
        disabled={isServerLocked}
        aria-label={`Enable ${mod.name}`}
        onChange={e => onToggleEnabled(e.target.checked)}
      />
    ),
  },
  actions: {
    label: 'Actions',
    align: 'right',
    renderCell: ({
      mod,
      index,
      totalMods,
      isServerLocked,
      canReorder,
      onEdit,
      onMarkSynced,
      onMoveUp,
      onMoveDown,
      onDelete,
    }) => (
      <DotsFloatingMenu
        ariaLabel={`Actions for ${mod.name}`}
        options={buildModRowMenuOptions({
          mod,
          index,
          totalMods,
          isServerLocked,
          canReorder,
          onEdit,
          onMarkSynced,
          onMoveUp,
          onMoveDown,
          onDelete,
        })}
      />
    ),
  },
};
