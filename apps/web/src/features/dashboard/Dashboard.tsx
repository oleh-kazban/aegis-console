import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Plus, Server, ShieldCheck } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import type { HealthResponseDto } from '@aegis/api-contracts';
import { Button } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';
import { useActiveServer } from '@aegis/web/core';

import { useAuth } from '../auth';
import { CreateServerModal } from '../server-settings';

import { formatUptime } from './format-uptime';

export function Dashboard() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [health, setHealth] = useState<HealthResponseDto | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const { servers, activeServer, isLoading: isServersLoading } = useActiveServer();

  useEffect(() => {
    apiClient.health
      .get()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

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

        {!isServersLoading && servers.length === 0 && (
          <EmptyServersState onAddServer={() => setIsCreateModalOpen(true)} />
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)] space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text-main)]">
              <ShieldCheck className="w-4 h-4 text-[var(--color-success)]" />
              <span>{t('dashboard.authStatus')}</span>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)]">
              {t('dashboard.role')}{' '}
              <span className="font-mono font-medium">
                {user && t(`shell.userProfile.roles.${user.role}`)}
              </span>
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)] space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text-main)]">
              <Server className="w-4 h-4 text-[var(--color-primary)]" />
              <span>{t('dashboard.connectivity')}</span>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)]">
              {t('dashboard.status')}{' '}
              <span className="font-semibold text-[var(--color-success)]">
                {health
                  ? t(`dashboard.health.${health.status}`, { defaultValue: health.status })
                  : t('dashboard.connecting')}
              </span>
            </p>
            <p className="text-xs text-[var(--color-text-secondary)]">
              {t('dashboard.uptime')}{' '}
              <span className="font-mono">{health ? formatUptime(health.uptime) : '—'}</span>
            </p>
            {activeServer && (
              <p className="text-xs text-[var(--color-text-secondary)]">
                {t('dashboard.activeConsole')}{' '}
                <span className="font-semibold text-[var(--color-text-main)]">
                  {activeServer.name}
                </span>{' '}
                ({t(`serverStatus.${activeServer.status}`)})
              </p>
            )}
          </div>
        </div>

        <CreateServerModal isOpen={isCreateModalOpen} onClose={() => setIsCreateModalOpen(false)} />
      </div>
    </PageContainer>
  );
}

// ============================================================================
// Legacy Mock Dashboard Code (Temporarily commented out for E2E Sign In flow)
// ============================================================================
// export function LegacyMockDashboard() {
//   /* Previous static mockup with Chernarus panorama, KPI cards, and mod list */
// }
