import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';

import { useNavigate } from '@tanstack/react-router';

import { EmptyServersState, PageContainer } from '@aegis/web/components';
import { useActiveServer } from '@aegis/web/core';

import { BackupRetentionCard } from './BackupRetentionCard';
import { ServerBackups } from './ServerBackups';

/** Backups page (DSM-00215): create, list and delete the backups of the active server. */
export function BackupsView() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { servers, activeServer, isLoading } = useActiveServer();

  if (isLoading && !activeServer) {
    return (
      <PageContainer>
        <div className="h-48 animate-pulse rounded-2xl bg-[var(--color-surface-subtle)]" />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="space-y-6">
        <div className="border-b border-[var(--color-border)] pb-6">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('backups.title')}
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{t('backups.subtitle')}</p>
        </div>
        {servers.length === 0 || !activeServer ? (
          <EmptyServersState onAddServer={() => void navigate({ to: '/settings/server' })} />
        ) : (
          <Fragment key={activeServer.id}>
            <ServerBackups server={activeServer} />
            <BackupRetentionCard serverId={activeServer.id} />
          </Fragment>
        )}
      </div>
    </PageContainer>
  );
}
