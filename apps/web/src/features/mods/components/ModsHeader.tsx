import { Trans, useTranslation } from 'react-i18next';

import { CloudDownload, Download, Plus, RefreshCw, ShieldCheck, Upload } from 'lucide-react';

import type { ServerStatus } from '@aegis/api-contracts';
import { Button, StatusTag } from '@aegis/ui';
import { getServerStatusPresentation } from '@aegis/web/core';

export function ModsHeader({
  serverName,
  serverStatus,
  isServerLocked,
  isCheckingUpdates,
  isDownloadingBatch,
  isVerifyingMods,
  isWorkshopReady = true,
  steamDisabledReason,
  hasWorkshopMods,
  onCheckUpdates,
  onDownloadBatch,
  onVerifyAll,
  onOpenImportModal,
  onOpenExportModal,
  onOpenAddModal,
}: {
  serverName: string;
  serverStatus: ServerStatus;
  isServerLocked: boolean;
  isCheckingUpdates: boolean;
  isDownloadingBatch?: boolean;
  isVerifyingMods?: boolean;
  isWorkshopReady?: boolean;
  steamDisabledReason?: string;
  hasWorkshopMods: boolean;
  onCheckUpdates: () => void;
  onDownloadBatch?: () => void;
  onVerifyAll?: () => void;
  onOpenImportModal: () => void;
  onOpenExportModal: () => void;
  onOpenAddModal: () => void;
}) {
  const { t } = useTranslation();
  const statusPresentation = getServerStatusPresentation(serverStatus);
  const steamActionsBlocked = isServerLocked || !hasWorkshopMods || !isWorkshopReady;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[var(--color-border)]">
      <div>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('mods.page.title')}
          </h1>
          <StatusTag status={statusPresentation.tagStatus} label={statusPresentation.label} />
        </div>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          <Trans
            t={t}
            i18nKey="mods.page.subtitle"
            values={{ serverName }}
            components={{
              server: <span className="font-semibold text-[var(--color-text-main)]" />,
            }}
          />
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          leftIcon={RefreshCw}
          isLoading={isCheckingUpdates}
          onClick={onCheckUpdates}
        >
          {t('mods.header.checkUpdates')}
        </Button>
        {onDownloadBatch && (
          <Button
            variant="secondary"
            leftIcon={CloudDownload}
            disabled={steamActionsBlocked}
            isLoading={Boolean(isDownloadingBatch)}
            title={!isWorkshopReady ? steamDisabledReason : undefined}
            onClick={onDownloadBatch}
          >
            {t('mods.sync.downloadAll')}
          </Button>
        )}
        {onVerifyAll && (
          <Button
            variant="secondary"
            leftIcon={ShieldCheck}
            disabled={steamActionsBlocked}
            isLoading={Boolean(isVerifyingMods)}
            title={!isWorkshopReady ? steamDisabledReason : undefined}
            onClick={onVerifyAll}
          >
            {t('mods.sync.verifyAll')}
          </Button>
        )}
        <Button
          variant="secondary"
          leftIcon={Upload}
          disabled={isServerLocked}
          onClick={onOpenImportModal}
        >
          {t('mods.header.importPreset')}
        </Button>
        <Button
          variant="secondary"
          leftIcon={Download}
          disabled={!hasWorkshopMods}
          title={!hasWorkshopMods ? t('mods.header.exportUnavailable') : undefined}
          onClick={onOpenExportModal}
        >
          {t('mods.header.exportPreset')}
        </Button>
        <Button
          variant="primary"
          leftIcon={Plus}
          disabled={isServerLocked}
          onClick={onOpenAddModal}
        >
          {t('mods.header.addMod')}
        </Button>
      </div>
    </div>
  );
}
