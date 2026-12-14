import { useTranslation } from 'react-i18next';

import { Link } from '@tanstack/react-router';

import {
  SERVER_PLAYERS_UNAVAILABLE_REASON as REASON,
  type ServerPlayersUnavailableReason,
} from '@aegis/api-contracts';
import { Notice } from '@aegis/ui';

const SETTINGS_REASONS: readonly ServerPlayersUnavailableReason[] = [
  REASON.NOT_CONFIGURED,
  REASON.SECRET_UNAVAILABLE,
  REASON.LOGIN_FAILED,
  REASON.UNREACHABLE,
  // On Windows a closed or wrong RCON port gives no socket error, only silence.
  REASON.TIMEOUT,
];

function SettingsLink() {
  const { t } = useTranslation();
  return (
    <Link
      to="/settings/server"
      search
      className="inline-flex min-h-6 items-center underline text-[var(--color-text-main)] focus-visible:focus-ring"
    >
      {t('players.openSettings')}
    </Link>
  );
}

function UnavailableNotice({
  reason,
  isStarting,
}: {
  reason: ServerPlayersUnavailableReason;
  isStarting: boolean;
}) {
  const { t } = useTranslation();
  const isStopped = reason === REASON.NOT_RUNNING;
  const storedOnly = t('players.unavailable.storedOnly');

  return (
    <Notice
      variant={isStopped ? 'info' : 'warning'}
      title={
        isStopped && isStarting
          ? t('players.unavailable.not-running.starting')
          : t(`players.unavailable.${reason}.title`)
      }
      action={SETTINGS_REASONS.includes(reason) ? <SettingsLink /> : undefined}
    >
      {reason !== REASON.NOT_RUNNING && <>{t(`players.unavailable.${reason}.description`)} </>}
      {storedOnly}
    </Notice>
  );
}

export function PlayersNotices({
  reason,
  isStarting,
  requestFailed,
  hasData,
  time,
  bansUnreadable,
  whitelistUnreadable,
  whitelistDisabled,
}: {
  reason: ServerPlayersUnavailableReason | null;
  isStarting: boolean;
  requestFailed: boolean;
  hasData: boolean;
  /** When the shown list was read. */
  time: string;
  bansUnreadable: boolean;
  whitelistUnreadable: boolean;
  whitelistDisabled: boolean;
}) {
  const { t } = useTranslation();
  return (
    <>
      {reason && <UnavailableNotice key="unavailable" reason={reason} isStarting={isStarting} />}
      {requestFailed && (
        <Notice
          key="failed"
          variant="danger"
          title={hasData ? t('players.stale.title') : t('players.loadError.title')}
        >
          {hasData ? t('players.stale.description', { time }) : t('players.loadError.description')}
        </Notice>
      )}
      {bansUnreadable && (
        <Notice key="bans" variant="danger" title={t('players.bans.loadError.title')}>
          {t('players.bans.loadError.description')}
        </Notice>
      )}
      {whitelistUnreadable && (
        <Notice key="whitelist" variant="danger" title={t('players.whitelist.loadError.title')}>
          {t('players.whitelist.loadError.description')}
        </Notice>
      )}
      {whitelistDisabled && (
        <Notice
          key="disabled"
          variant="info"
          title={t('players.whitelist.disabledNotice.title')}
          action={<SettingsLink />}
        >
          {t('players.whitelist.disabledNotice.description')}
        </Notice>
      )}
    </>
  );
}
