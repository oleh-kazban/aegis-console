import { useTranslation } from 'react-i18next';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useParams } from '@tanstack/react-router';

import { PageContainer } from '@aegis/web/components';
import { serverQueries, serverQueryKeys, useActiveServer } from '@aegis/web/core';

import { findModule, localized } from '../../core/modules/module-registry';

import { ModulesLoadError } from './ModulesLoadError';

// One stable element: `Navigate` navigates again whenever it gets new props, which loops.
const toDashboard = (
  <Navigate to="/dashboard" replace search={prev => ({ serverId: prev.serverId })} />
);

function Placeholder() {
  return (
    <PageContainer>
      <div className="h-48 animate-pulse rounded-2xl bg-[var(--color-surface-subtle)]" />
    </PageContainer>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <PageContainer>
      <ModulesLoadError onRetry={onRetry} />
    </PageContainer>
  );
}

/** Host of `/modules/<id>`: shows the page of a module that is active on the server. */
export function ModulePage() {
  const { i18n } = useTranslation();
  const queryClient = useQueryClient();
  // The id is only compared with the build list, never put into an API path.
  const { moduleId } = useParams({ strict: false });
  const entry = moduleId ? findModule(moduleId) : undefined;
  const Page = entry?.part?.Page;
  const { activeServer, isLoading, error } = useActiveServer();
  const serverId = activeServer?.id ?? '';
  const { data, isError, isFetching, refetch } = useQuery({
    ...serverQueries.modules(serverId),
    enabled: Boolean(Page) && Boolean(serverId),
  });

  if (!entry || !Page) return toDashboard;
  if (isLoading && !activeServer) return <Placeholder />;
  if (!activeServer) {
    return error ? (
      <LoadFailed
        onRetry={() => void queryClient.refetchQueries({ queryKey: serverQueryKeys.list() })}
      />
    ) : (
      toDashboard
    );
  }
  if (!data) return isError ? <LoadFailed onRetry={() => void refetch()} /> : <Placeholder />;
  if (!data.modules.some(item => item.id === moduleId && item.active)) {
    // A cached "inactive" may be out of date; wait for the running refetch before leaving.
    return isFetching ? <Placeholder /> : toDashboard;
  }

  return (
    <PageContainer>
      <div className="space-y-6">
        <div className="border-b border-[var(--color-border)] pb-6">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)] wrap-anywhere">
            {localized(entry.manifest.name, i18n.language)}
          </h1>
        </div>
        <Page key={serverId} serverId={serverId} />
      </div>
    </PageContainer>
  );
}
