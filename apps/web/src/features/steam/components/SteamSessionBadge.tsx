import { useTranslation } from 'react-i18next';

import { StatusTag } from '@aegis/ui';

export function SteamSessionBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  switch (status) {
    case 'AUTHENTICATED':
      return <StatusTag status="online" label={t('steam.session.authenticated')} />;
    case 'CHALLENGE_REQUIRED':
      return <StatusTag status="warning" label={t('steam.session.challengeRequired')} />;
    case 'EXPIRED':
      return <StatusTag status="danger" label={t('steam.session.expired')} />;
    case 'UNAUTHENTICATED':
    default:
      return <StatusTag status="offline" label={t('steam.session.unauthenticated')} />;
  }
}
