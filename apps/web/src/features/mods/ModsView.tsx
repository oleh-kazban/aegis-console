import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import { isServerActiveStatus, type ServerModDto } from '@aegis/api-contracts';
import { Checkbox, Confirmation, Notice, ProgressBar, useSortableList } from '@aegis/ui';
import {
  CurrentModLine,
  EmptyServersState,
  PageContainer,
  TaskStageSummary,
} from '@aegis/web/components';
import { findCurrentItem, useActiveServer, useNow } from '@aegis/web/core';

import { TASKS_QUERY_KEY } from '../../core/realtime/task-progress.realtime';
import { CreateServerModal } from '../server-settings';
import { useSteamCmdHealth } from '../steam';

import { AddModModal } from './components/AddModModal';
import { EditModModal } from './components/EditModModal';
import { ExportPresetModal } from './components/ExportPresetModal';
import { ImportModsModal } from './components/ImportModsModal';
import { LaunchParamsPreviewCard } from './components/LaunchParamsPreviewCard';
import { ModsHeader } from './components/ModsHeader';
import { ModsStatusBanners } from './components/ModsStatusBanners';
import { ModsTable } from './components/ModsTable';
import { ModsToolbar } from './components/ModsToolbar';
import { ReplaceRealFoldersDialog } from './components/ReplaceRealFoldersDialog';
import { useModMutations } from './hooks/useModMutations';
import { useModsList } from './hooks/useModsList';
import { useModsTableState } from './hooks/useModsTableState';

// Matches the `modIds` cap in replaceRealFoldersSchema.
const REPLACE_REAL_FOLDERS_MAX = 200;

export function ModsView() {
  const { t } = useTranslation();
  const { servers, activeServer, activeServerId, isLoading: isServersLoading } = useActiveServer();

  const [isCreateServerOpen, setIsCreateServerOpen] = useState(false);
  const [isAddModOpen, setIsAddModOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [editingMod, setEditingMod] = useState<ServerModDto | null>(null);
  const [deletingMod, setDeletingMod] = useState<ServerModDto | null>(null);
  const [deleteWorkshopCache, setDeleteWorkshopCache] = useState(false);
  const [replacingMods, setReplacingMods] = useState<ServerModDto[] | null>(null);

  const serverId = activeServerId ?? '';
  const { health, isReady: isSteamCmdReady, isWorkshopReady } = useSteamCmdHealth();
  let steamDisabledReason: string | undefined;
  if (!isSteamCmdReady) {
    steamDisabledReason = t('steam.health.unavailableTooltip');
  } else if (!isWorkshopReady) {
    steamDisabledReason = t('steam.health.workshopPathMissingTooltip');
  }

  const { data: tasksData } = useQuery({
    queryKey: TASKS_QUERY_KEY,
    queryFn: () => apiClient.tasks.list(),
    staleTime: 30_000,
  });
  const activeModTask = (tasksData?.tasks ?? []).find(
    task =>
      task.state === 'running' &&
      task.serverId === serverId &&
      (task.kind === 'mod_download' ||
        task.kind === 'mod_batch_download' ||
        task.kind === 'mod_verify'),
  );

  const now = useNow(1000, findCurrentItem(activeModTask?.progress.items) !== undefined);
  const stageItems = new Map((activeModTask?.progress.items ?? []).map(item => [item.modId, item]));

  const {
    modsResponse,
    mods,
    installedWorkshopIds,
    hasWorkshopMods,
    isLoading: isModsLoading,
    error: modsError,
  } = useModsList(serverId);

  const tableState = useModsTableState(mods);
  const { isFiltered, isCustomSorted } = tableState;

  const isServerLocked = activeServer ? isServerActiveStatus(activeServer.status) : false;
  const canReorder = !isServerLocked && !isFiltered && !isCustomSorted && mods.length > 1;

  const {
    toggleMutation,
    markSyncedMutation,
    deleteMutation,
    reorderMutation,
    checkUpdatesMutation,
    downloadMutation,
    downloadBatchMutation,
    verifyMutation,
    replaceRealFoldersMutation,
  } = useModMutations(serverId, {
    onReplaced: () => setReplacingMods(null),
    onDeleted: () => {
      setDeletingMod(null);
      setDeleteWorkshopCache(false);
    },
  });

  const realFolderMods = mods.filter(m => m.installStatus === 'real_folder');
  const isReplaceDisabled =
    isServerLocked || activeModTask !== undefined || replaceRealFoldersMutation.isPending;
  let replaceDisabledReason: string | undefined;
  if (isServerLocked) replaceDisabledReason = t('mods.banners.realFoldersLocked');
  else if (activeModTask) replaceDisabledReason = t('mods.banners.realFoldersBusy');
  const remainingReal =
    replacingMods && replacingMods.length > 1
      ? Math.max(0, realFolderMods.length - replacingMods.length)
      : 0;
  const sortable = useSortableList({
    items: mods,
    getId: mod => mod.id,
    disabled: !canReorder,
    onReorder: reordered => {
      if (reordered.every((m, idx) => m.id === mods[idx]?.id)) return;
      reorderMutation.mutate(reordered.map(m => m.id));
    },
  });

  if (isServersLoading || (Boolean(serverId) && isModsLoading)) {
    return (
      <PageContainer>
        <div className="space-y-6">
          <div className="h-8 w-64 bg-[var(--color-surface-subtle)] animate-pulse rounded" />
          <div className="h-64 bg-[var(--color-surface-subtle)] animate-pulse rounded-2xl" />
          <div className="h-40 bg-[var(--color-surface-subtle)] animate-pulse rounded-2xl" />
        </div>
      </PageContainer>
    );
  }

  if (servers.length === 0) {
    return (
      <PageContainer>
        <div className="space-y-6">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('mods.page.title')}
          </h1>
          <EmptyServersState onAddServer={() => setIsCreateServerOpen(true)} />
          <CreateServerModal
            isOpen={isCreateServerOpen}
            onClose={() => setIsCreateServerOpen(false)}
          />
        </div>
      </PageContainer>
    );
  }

  if (modsError || !activeServer || !modsResponse) {
    return (
      <PageContainer>
        <Notice variant="danger" title={t('mods.page.loadErrorTitle')}>
          {t('mods.page.loadErrorDescription')}
        </Notice>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="space-y-6">
        <ModsHeader
          serverName={activeServer.name}
          serverStatus={activeServer.status}
          isServerLocked={isServerLocked}
          isCheckingUpdates={checkUpdatesMutation.isPending}
          isDownloadingBatch={downloadBatchMutation.isPending}
          isVerifyingMods={verifyMutation.isPending}
          isWorkshopReady={isWorkshopReady}
          steamDisabledReason={steamDisabledReason}
          isSteamCmdUnavailable={health !== undefined && !isSteamCmdReady}
          hasWorkshopMods={hasWorkshopMods}
          onCheckUpdates={() => checkUpdatesMutation.mutate()}
          onDownloadBatch={() => downloadBatchMutation.mutate()}
          onVerifyAll={() => verifyMutation.mutate(undefined)}
          onOpenImportModal={() => setIsImportModalOpen(true)}
          onOpenExportModal={() => setIsExportModalOpen(true)}
          onOpenAddModal={() => setIsAddModOpen(true)}
        />

        {activeModTask && (
          <Notice variant="info" title={activeModTask.label}>
            <div className="space-y-2 pt-1">
              <p
                aria-live="polite"
                aria-atomic="true"
                className="text-xs text-[var(--color-text-secondary)]"
              >
                {activeModTask.message ?? activeModTask.progress.phase}
              </p>
              <CurrentModLine task={activeModTask} now={now} />
              <ProgressBar
                value={activeModTask.progress.percent ?? 0}
                size="md"
                indeterminate={activeModTask.progress.percent === null}
                active
                showValue={activeModTask.progress.percent !== null}
                ariaValueText={
                  activeModTask.progress.percent === null
                    ? undefined
                    : t('shell.tasks.progressActive', {
                        percent: Math.round(activeModTask.progress.percent),
                      })
                }
                aria-label={activeModTask.label}
              />
              <TaskStageSummary task={activeModTask} now={now} />
            </div>
          </Notice>
        )}

        <ModsStatusBanners
          serverStatus={activeServer.status}
          isServerLocked={isServerLocked}
          updateAvailableCount={modsResponse.updateAvailableCount}
          isFiltered={isFiltered}
          isCustomSorted={isCustomSorted}
          onResetSort={tableState.resetSort}
          realFolderCount={realFolderMods.length}
          isReplaceDisabled={isReplaceDisabled}
          replaceDisabledReason={replaceDisabledReason}
          onReplaceRealFolders={() =>
            setReplacingMods(realFolderMods.slice(0, REPLACE_REAL_FOLDERS_MAX))
          }
        />

        <ModsToolbar
          searchQuery={tableState.searchQuery}
          onSearchChange={tableState.setSearchQuery}
          statusFilter={tableState.statusFilter}
          onStatusFilterChange={tableState.setStatusFilter}
          targetFilter={tableState.targetFilter}
          onTargetFilterChange={tableState.setTargetFilter}
          columns={tableState.columns}
          onColumnVisibilityChange={tableState.handleColumnVisibilityChange}
          onColumnsReorder={tableState.handleColumnsReorder}
          onResetColumns={tableState.handleResetColumns}
          onShowAllColumns={tableState.handleShowAllColumns}
        />

        <ModsTable
          visibleColumns={tableState.visibleColumns}
          sortState={tableState.sortState}
          onSort={tableState.handleSort}
          mods={tableState.sortedMods}
          totalMods={mods.length}
          hasAnyMods={mods.length > 0}
          isServerLocked={isServerLocked}
          isWorkshopReady={isWorkshopReady}
          isReplaceDisabled={isReplaceDisabled}
          canReorder={canReorder}
          sortable={sortable}
          stageItems={stageItems}
          now={now}
          onToggleEnabled={(mod, enabled) => toggleMutation.mutate({ modId: mod.id, enabled })}
          onEdit={setEditingMod}
          onMarkSynced={mod => markSyncedMutation.mutate(mod)}
          onDownload={mod => downloadMutation.mutate(mod)}
          onVerify={mod => verifyMutation.mutate(mod)}
          onReplaceRealFolder={mod => setReplacingMods([mod])}
          onMoveUp={mod => sortable.moveItem(mod.id, 'up')}
          onMoveDown={mod => sortable.moveItem(mod.id, 'down')}
          onDelete={mod => {
            setDeleteWorkshopCache(false);
            setDeletingMod(mod);
          }}
          onOpenAddModal={() => setIsAddModOpen(true)}
        />

        <LaunchParamsPreviewCard launchPreview={modsResponse.launchPreview} />

        <AddModModal
          isOpen={isAddModOpen}
          serverId={serverId}
          installedWorkshopIds={installedWorkshopIds}
          onClose={() => setIsAddModOpen(false)}
        />

        <ImportModsModal
          isOpen={isImportModalOpen}
          serverId={serverId}
          installedMods={modsResponse.mods}
          installedWorkshopIds={installedWorkshopIds}
          isServerLocked={isServerLocked}
          onClose={() => setIsImportModalOpen(false)}
        />

        <ExportPresetModal
          isOpen={isExportModalOpen}
          serverName={activeServer.name}
          serverId={serverId}
          mods={modsResponse.mods}
          onClose={() => setIsExportModalOpen(false)}
        />

        <EditModModal
          isOpen={Boolean(editingMod)}
          mod={editingMod}
          serverId={serverId}
          isServerLocked={isServerLocked}
          onClose={() => setEditingMod(null)}
        />

        {replacingMods && (
          <ReplaceRealFoldersDialog
            mods={replacingMods}
            isLoading={replaceRealFoldersMutation.isPending}
            remaining={remainingReal}
            onConfirm={() =>
              replaceRealFoldersMutation.mutate({
                modIds: replacingMods.map(m => m.id),
                remaining: remainingReal,
              })
            }
            onCancel={() => setReplacingMods(null)}
          />
        )}

        {deletingMod && (
          <Confirmation
            title={t('mods.remove.title')}
            description={
              <div className="space-y-3">
                <p>
                  {t('mods.remove.description', {
                    name: deletingMod.name,
                    serverName: activeServer.name,
                  })}
                </p>
                {deletingMod.canDeleteWorkshopCache && (
                  <Checkbox
                    label={t('mods.remove.deleteCacheLabel')}
                    checked={deleteWorkshopCache}
                    onChange={e => setDeleteWorkshopCache(e.target.checked)}
                  />
                )}
              </div>
            }
            variant="danger"
            confirmLabel={t('mods.remove.confirm')}
            cancelLabel={t('common.actions.cancel')}
            isLoading={deleteMutation.isPending}
            onConfirm={() =>
              deleteMutation.mutate({ mod: deletingMod, deleteCache: deleteWorkshopCache })
            }
            onCancel={() => {
              setDeletingMod(null);
              setDeleteWorkshopCache(false);
            }}
          />
        )}
      </div>
    </PageContainer>
  );
}
