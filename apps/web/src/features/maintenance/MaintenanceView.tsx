import { Trans, useTranslation } from 'react-i18next';

import { useNavigate } from '@tanstack/react-router';

import { EmptyServersState, PageContainer } from '@aegis/web/components';
import { useActiveServer } from '@aegis/web/core';

import { LogRetentionCard } from './components/LogRetentionCard';
import { PlayerWarningsCard } from './components/PlayerWarningsCard';
import { ScheduledRestartsCard } from './components/ScheduledRestartsCard';
import { ServerLifecycleCard } from './components/ServerLifecycleCard';
import { ServerUpdatesCard } from './components/ServerUpdatesCard';
import { UnattendedRunningCard } from './components/UnattendedRunningCard';
import { WipeServerCard } from './components/WipeServerCard';

/** Maintenance & Lifecycle page (DSM-00169): lifecycle actions for the active server. */
export function MaintenanceView() {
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

  if (servers.length === 0 || !activeServer) {
    return (
      <PageContainer>
        <div className="space-y-6">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('maintenance.page.title')}
          </h1>
          <EmptyServersState onAddServer={() => void navigate({ to: '/settings/server' })} />
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="space-y-8">
        <div className="border-b border-[var(--color-border)] pb-6">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('maintenance.page.title')}
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            <Trans
              i18nKey="maintenance.page.subtitle"
              values={{ name: activeServer.name }}
              components={{
                name: <span className="font-semibold text-[var(--color-text-main)]" />,
              }}
            />
          </p>
        </div>
        <ServerLifecycleCard server={activeServer} />
        <ServerUpdatesCard key={`updates-${activeServer.id}`} server={activeServer} />
        <UnattendedRunningCard key={`unattended-${activeServer.id}`} serverId={activeServer.id} />
        <ScheduledRestartsCard key={activeServer.id} serverId={activeServer.id} />
        <PlayerWarningsCard key={`warnings-${activeServer.id}`} serverId={activeServer.id} />
        <LogRetentionCard key={`log-retention-${activeServer.id}`} serverId={activeServer.id} />
        <WipeServerCard key={`wipe-${activeServer.id}`} server={activeServer} />
      </div>
    </PageContainer>
  );
}
