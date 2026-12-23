import { useTranslation } from 'react-i18next';

import { Link } from '@tanstack/react-router';
import { ExternalLink, Search } from 'lucide-react';

import type { ModLoadTarget } from '@aegis/api-contracts';
import { Button, Input, Notice, Pagination } from '@aegis/ui';

import { ResolvedWorkshopItemList } from './ResolvedWorkshopItemList';
import { useWorkshopSearch } from './useWorkshopSearch';
import { WorkshopImportOptions } from './WorkshopImportOptions';

export function WorkshopSearchTab({
  serverId,
  installedWorkshopIds,
  loadTarget,
  onLoadTargetChange,
  onClose,
  onCancel,
}: {
  serverId: string;
  installedWorkshopIds: Set<string>;
  loadTarget: ModLoadTarget;
  onLoadTargetChange: (target: ModLoadTarget) => void;
  /** Closes after a successful add. */
  onClose: () => void;
  /** Closes on user cancel; asks first when the Local Mod tab holds unsaved input. */
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const {
    query,
    setQuery,
    page,
    pageSize,
    totalPages,
    searchResult,
    missingApiKey,
    selectedIds,
    selectedItems,
    markAsInstalled,
    setMarkAsInstalled,
    installAfterAdd,
    setInstallAfterAdd,
    isWorkshopReady,
    isSearching,
    isAdding,
    handleSearch,
    toggleItem,
    handleBatchAdd,
  } = useWorkshopSearch({ serverId, installedWorkshopIds, loadTarget, onClose });

  return (
    <div className="space-y-4">
      <form
        noValidate
        onSubmit={e => {
          e.preventDefault();
          handleSearch(1);
        }}
        className="flex items-start gap-2"
      >
        <div className="flex-1">
          <Input
            label={t('mods.addMod.search.label')}
            placeholder={t('mods.addMod.search.placeholder')}
            value={query}
            leftIcon={Search}
            onChange={e => setQuery(e.target.value)}
          />
        </div>
        <div className="pt-6">
          <Button variant="secondary" type="submit" isLoading={isSearching}>
            {t('mods.addMod.search.submit')}
          </Button>
        </div>
      </form>

      {missingApiKey && (
        <Notice
          variant="warning"
          title={t('mods.addMod.search.apiKeyTitle')}
          action={
            <Link
              to="/settings/steam"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-primary)] hover:underline"
            >
              {t('mods.addMod.search.apiKeyLink')}
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          }
        >
          {t('mods.addMod.search.apiKeyBody')}
        </Notice>
      )}

      {searchResult && (
        <div className="space-y-3">
          {searchResult.items.length === 0 ? (
            <p className="text-xs text-[var(--color-text-muted)] py-6 text-center">
              {t('mods.addMod.search.noResults')}
            </p>
          ) : (
            <>
              <ResolvedWorkshopItemList
                items={searchResult.items}
                installedWorkshopIds={installedWorkshopIds}
                selectedIds={selectedIds}
                onToggleItem={toggleItem}
              />

              <Pagination
                page={page}
                totalPages={totalPages}
                totalItems={searchResult.total}
                pageSize={pageSize}
                siblingCount={1}
                disabled={isSearching}
                onPageChange={nextPage => handleSearch(nextPage)}
              />

              <WorkshopImportOptions
                loadTarget={loadTarget}
                onLoadTargetChange={onLoadTargetChange}
                markAsInstalled={markAsInstalled}
                onMarkAsInstalledChange={setMarkAsInstalled}
                markAsInstalledDescription={t('mods.addMod.search.markInstalledHint')}
                installAfterAdd={installAfterAdd}
                onInstallAfterAddChange={setInstallAfterAdd}
                installAfterAddDisabled={!isWorkshopReady}
                installAfterAddHint={
                  isWorkshopReady ? undefined : t('steam.health.unavailableTooltip')
                }
              />
            </>
          )}
        </div>
      )}

      <div className="flex justify-end gap-3 pt-4 border-t border-[var(--color-border)]">
        <Button variant="secondary" type="button" onClick={onCancel}>
          {t('common.actions.cancel')}
        </Button>
        <Button
          variant="primary"
          type="button"
          disabled={selectedItems.length === 0}
          isLoading={isAdding}
          onClick={handleBatchAdd}
        >
          {selectedItems.length > 0
            ? t('mods.addMod.search.addCount', { count: selectedItems.length })
            : t('mods.addMod.search.addSelected')}
        </Button>
      </div>
    </div>
  );
}
