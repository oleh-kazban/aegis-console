import { Trans, useTranslation } from 'react-i18next';

import { Link } from '@tanstack/react-router';
import { CloudDownload, Download, Plus, RefreshCw, ShieldCheck, Upload } from 'lucide-react';

import type { ServerStatus } from '@aegis/api-contracts';
import { Button, StatusTag, Tooltip } from '@aegis/ui';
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
  isSteamCmdUnavailable = false,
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
  isSteamCmdUnavailable?: boolean;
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
  // `aria-disabled` keeps the button focusable, so the tooltip can say why it does nothing.
  const steamButtonState = isSteamCmdUnavailable
    ? { 'aria-disabled': true }
    : {
        disabled: steamActionsBlocked,
        title: !isWorkshopReady ? steamDisabledReason : undefined,
      };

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
          <Tooltip content={steamDisabledReason} disabled={!isSteamCmdUnavailable}>
            <Button
              variant="secondary"
              leftIcon={CloudDownload}
              {...steamButtonState}
              isLoading={Boolean(isDownloadingBatch)}
              onClick={isSteamCmdUnavailable ? undefined : onDownloadBatch}
            >
              {t('mods.sync.downloadAll')}
            </Button>
          </Tooltip>
        )}
        {onVerifyAll && (
          <Tooltip content={steamDisabledReason} disabled={!isSteamCmdUnavailable}>
            <Button
              variant="secondary"
              leftIcon={ShieldCheck}
              {...steamButtonState}
              isLoading={Boolean(isVerifyingMods)}
              onClick={isSteamCmdUnavailable ? undefined : onVerifyAll}
            >
              {t('mods.sync.verifyAll')}
            </Button>
          </Tooltip>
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
        {isSteamCmdUnavailable && (onDownloadBatch || onVerifyAll) && (
          <Link to="/settings/steam" className="text-xs text-[var(--color-primary)] underline">
            {t('steam.health.openSettings')}
          </Link>
        )}
      </div>
    </div>
  );
}
