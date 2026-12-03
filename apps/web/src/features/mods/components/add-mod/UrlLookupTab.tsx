import type { ModLoadTarget } from '@aegis/api-contracts';
import { Button, Input, Notice } from '@aegis/ui';

import { ResolvedWorkshopItemList } from './ResolvedWorkshopItemList';
import { useUrlLookup } from './useUrlLookup';
import { WorkshopImportOptions } from './WorkshopImportOptions';

export function UrlLookupTab({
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
    input,
    setInput,
    inputError,
    lookupResult,
    selectedIds,
    selectedItems,
    markAsInstalled,
    setMarkAsInstalled,
    isLookingUp,
    isSubmitting,
    handleLookup,
    toggleItem,
    handleAddSelected,
  } = useUrlLookup({ serverId, installedWorkshopIds, loadTarget, onClose });

  return (
    <div className="space-y-4">
      <form noValidate onSubmit={handleLookup} className="flex items-start gap-2">
        <div className="flex-1">
          <Input
            label="Steam Workshop URL or PublishedFileId"
            placeholder="e.g. 1559212036 or https://steamcommunity.com/sharedfiles/filedetails/?id=1559212036"
            value={input}
            error={inputError}
            onChange={e => setInput(e.target.value)}
          />
        </div>
        <div className="pt-6">
          <Button variant="secondary" type="submit" isLoading={isLookingUp}>
            Lookup
          </Button>
        </div>
      </form>

      {lookupResult && (
        <div className="space-y-3">
          {lookupResult.kind === 'collection' && (
            <div className="flex items-center justify-between text-xs text-[var(--color-text-secondary)]">
              <span>
                Collection:{' '}
                <strong className="text-[var(--color-text-main)]">
                  {lookupResult.collectionTitle ?? 'Steam Workshop Collection'}
                </strong>
              </span>
              <span>{lookupResult.items.length} DayZ mod(s) resolved</span>
            </div>
          )}

          {lookupResult.skippedCount > 0 && (
            <Notice variant="warning" title="Non-DayZ Items Filtered">
              {lookupResult.skippedCount} item(s) were skipped because they do not target DayZ
              (AppID 221100) or are unavailable.
            </Notice>
          )}

          {lookupResult.items.length > 0 && (
            <>
              <ResolvedWorkshopItemList
                items={lookupResult.items}
                installedWorkshopIds={installedWorkshopIds}
                selectedIds={selectedIds}
                onToggleItem={toggleItem}
              />

              <WorkshopImportOptions
                loadTarget={loadTarget}
                onLoadTargetChange={onLoadTargetChange}
                markAsInstalled={markAsInstalled}
                onMarkAsInstalledChange={setMarkAsInstalled}
                markAsInstalledDescription="Initialize sync status as Up to date instead of Not synced"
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
          isLoading={isSubmitting}
          onClick={handleAddSelected}
        >
          {selectedItems.length > 1 ? `Add ${selectedItems.length} Mods` : 'Add Selected Mod'}
        </Button>
      </div>
    </div>
  );
}
