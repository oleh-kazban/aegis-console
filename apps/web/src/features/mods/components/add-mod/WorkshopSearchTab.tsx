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
            label="Search DayZ Steam Workshop"
            placeholder="e.g. CF, Community Online Tools, Trader..."
            value={query}
            leftIcon={Search}
            onChange={e => setQuery(e.target.value)}
          />
        </div>
        <div className="pt-6">
          <Button variant="secondary" type="submit" isLoading={isSearching}>
            Search
          </Button>
        </div>
      </form>

      {missingApiKey && (
        <Notice
          variant="warning"
          title="Steam Web API Key Required"
          action={
            <Link
              to="/settings/steam"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-primary)] hover:underline"
            >
              Configure Steam Web API Key in Steam Settings
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          }
        >
          Workshop keyword search requires a Steam Web API Key encrypted in the DSM appliance vault.
          You can still add mods anytime via the URL / ID / Collection tab without a key.
        </Notice>
      )}

      {searchResult && (
        <div className="space-y-3">
          {searchResult.items.length === 0 ? (
            <p className="text-xs text-[var(--color-text-muted)] py-6 text-center">
              No matching DayZ Workshop items found.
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
                markAsInstalledDescription="Initialize sync status as Up to date"
              />
            </>
          )}
        </div>
      )}

      <div className="flex justify-end gap-3 pt-4 border-t border-[var(--color-border)]">
        <Button variant="secondary" type="button" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="primary"
          type="button"
          disabled={selectedItems.length === 0}
          isLoading={isAdding}
          onClick={handleBatchAdd}
        >
          {selectedItems.length > 0 ? `Add ${selectedItems.length} Mod(s)` : 'Add Selected'}
        </Button>
      </div>
    </div>
  );
}
