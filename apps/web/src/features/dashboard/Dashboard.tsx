import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Plus } from 'lucide-react';

import { Button } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';
import { useActiveServer } from '@aegis/web/core';

import { useAuth } from '../auth';
import { CreateServerModal } from '../server-settings';

import { LogAlertsPanel } from './LogAlertsPanel';
import { PlayersKpiCard } from './PlayersKpiCard';
import { ServerHero } from './ServerHero';
import { SteamHealthBanner } from './SteamHealthBanner';
import { TelemetryKpiCards } from './TelemetryKpiCards';

export function Dashboard() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const { servers, activeServer, isLoading: isServersLoading } = useActiveServer();

  return (
    <PageContainer>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--color-text-main)]">
              {t('dashboard.title')}
            </h1>
            <p className="text-sm text-[var(--color-text-muted)] mt-1">
              <Trans
                i18nKey="dashboard.welcome"
                values={{ name: user?.username }}
                components={{ strong: <strong className="text-[var(--color-text-main)]" /> }}
              />
            </p>
          </div>

          {!isServersLoading && servers.length > 0 && (
            <Button variant="secondary" leftIcon={Plus} onClick={() => setIsCreateModalOpen(true)}>
              {t('dashboard.addServer')}
            </Button>
          )}
        </div>

        <SteamHealthBanner />

        {!isServersLoading && servers.length === 0 && (
          <EmptyServersState onAddServer={() => setIsCreateModalOpen(true)} />
        )}

        {activeServer && <ServerHero key={activeServer.id} server={activeServer} />}

        {activeServer && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <PlayersKpiCard key={activeServer.id} server={activeServer} />
            <TelemetryKpiCards key={`telemetry-${activeServer.id}`} server={activeServer} />
          </div>
        )}

        {activeServer && <LogAlertsPanel key={`alerts-${activeServer.id}`} server={activeServer} />}

        <CreateServerModal isOpen={isCreateModalOpen} onClose={() => setIsCreateModalOpen(false)} />
      </div>
    </PageContainer>
  );
}
