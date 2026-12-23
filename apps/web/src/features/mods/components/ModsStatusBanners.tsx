import { Trans, useTranslation } from 'react-i18next';

import type { ServerStatus } from '@aegis/api-contracts';
import { Button, Notice } from '@aegis/ui';

export function ModsStatusBanners({
  serverStatus,
  isServerLocked,
  updateAvailableCount,
  isFiltered,
  isCustomSorted,
  onResetSort,
  realFolderCount = 0,
  isReplaceDisabled = false,
  replaceDisabledReason,
  onReplaceRealFolders,
}: {
  realFolderCount?: number;
  isReplaceDisabled?: boolean;
  replaceDisabledReason?: string;
  onReplaceRealFolders?: () => void;
  serverStatus: ServerStatus;
  isServerLocked: boolean;
  updateAvailableCount: number;
  isFiltered: boolean;
  isCustomSorted: boolean;
  onResetSort: () => void;
}) {
  const { t } = useTranslation();
  const showReorderPaused = (isFiltered || isCustomSorted) && !isServerLocked;

  let reorderPausedText = '';
  if (isFiltered && isCustomSorted) {
    reorderPausedText = t('mods.banners.reorderPausedFilteredAndSorted');
  } else if (isFiltered) {
    reorderPausedText = t('mods.banners.reorderPausedFiltered');
  } else if (isCustomSorted) {
    reorderPausedText = t('mods.banners.reorderPausedSorted');
  }

  return (
    <>
      {isServerLocked && (
        <Notice variant="warning" title={t('mods.banners.lockedTitle')}>
          <Trans
            t={t}
            i18nKey="mods.banners.lockedBody"
            values={{ status: t(`serverStatus.${serverStatus}`) }}
            components={{ status: <strong className="uppercase" /> }}
          />
        </Notice>
      )}

      {realFolderCount > 0 && (
        <Notice variant="warning" title={t('mods.banners.realFoldersTitle')}>
          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
            <span>{t('mods.banners.realFoldersBody', { count: realFolderCount })}</span>
            <Button
              variant="primary"
              disabled={isReplaceDisabled}
              title={replaceDisabledReason}
              onClick={onReplaceRealFolders}
            >
              {t('mods.replace.menuAction')}
            </Button>
          </div>
        </Notice>
      )}

      {updateAvailableCount > 0 && (
        <Notice variant="info" title={t('mods.banners.updatesTitle')}>
          {t('mods.banners.updatesBody', { count: updateAvailableCount })}
        </Notice>
      )}

      {(showReorderPaused || isCustomSorted) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
          {showReorderPaused && <span>{reorderPausedText}</span>}
          {isCustomSorted && (
            <Button variant="text" onClick={onResetSort}>
              {t('mods.banners.resetSort')}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
