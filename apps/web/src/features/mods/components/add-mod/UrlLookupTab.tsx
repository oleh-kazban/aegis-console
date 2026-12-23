import { Trans, useTranslation } from 'react-i18next';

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
  const { t } = useTranslation();
  const {
    input,
    setInput,
    inputError,
    lookupResult,
    selectedIds,
    selectedItems,
    markAsInstalled,
    setMarkAsInstalled,
    installAfterAdd,
    setInstallAfterAdd,
    isWorkshopReady,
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
            label={t('mods.addMod.url.label')}
            placeholder={t('mods.addMod.url.placeholder')}
            value={input}
            error={inputError}
            onChange={e => setInput(e.target.value)}
          />
        </div>
        <div className="pt-6">
          <Button variant="secondary" type="submit" isLoading={isLookingUp}>
            {t('mods.addMod.url.lookup')}
          </Button>
        </div>
      </form>

      {lookupResult && (
        <div className="space-y-3">
          {lookupResult.kind === 'collection' && (
            <div className="flex items-center justify-between text-xs text-[var(--color-text-secondary)]">
              <span>
                <Trans
                  t={t}
                  i18nKey="mods.addMod.url.collection"
                  values={{
                    title: lookupResult.collectionTitle ?? t('mods.addMod.url.collectionFallback'),
                  }}
                  components={{ title: <strong className="text-[var(--color-text-main)]" /> }}
                />
              </span>
              <span>{t('mods.addMod.url.resolved', { count: lookupResult.items.length })}</span>
            </div>
          )}

          {lookupResult.skippedCount > 0 && (
            <Notice variant="warning" title={t('mods.addMod.url.skippedTitle')}>
              {t('mods.addMod.url.skipped', { count: lookupResult.skippedCount })}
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
                markAsInstalledDescription={t('mods.addMod.url.markInstalledHint')}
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
          isLoading={isSubmitting}
          onClick={handleAddSelected}
        >
          {selectedItems.length > 1
            ? t('mods.addMod.url.addCount', { count: selectedItems.length })
            : t('mods.addMod.url.addSelected')}
        </Button>
      </div>
    </div>
  );
}
