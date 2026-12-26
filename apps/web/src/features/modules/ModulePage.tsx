import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useParams } from '@tanstack/react-router';

import { PageContainer } from '@aegis/web/components';
import { serverQueries, serverQueryKeys, useActiveServer } from '@aegis/web/core';

import { findPage } from '../../core/modules/module-registry';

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

/** Host of `/modules/<id>/<page>`: gates the page of a module; the page draws itself. */
export function ModulePage() {
  const queryClient = useQueryClient();
  // The ids are only compared with the build list, never put into an API path.
  const { moduleId, pageId } = useParams({ strict: false });
  const page = moduleId && pageId ? findPage(moduleId, pageId) : undefined;
  const { activeServer, isLoading, error } = useActiveServer();
  const serverId = activeServer?.id ?? '';
  const { data, isError, isFetching, refetch } = useQuery({
    ...serverQueries.modules(serverId),
    enabled: Boolean(page) && Boolean(serverId),
  });

  if (!page) return toDashboard;
  const { Component } = page;
  // Keyed, so no local state carries over between pages or servers.
  const key = `${moduleId}/${pageId}/${serverId}`;
  if (isLoading && !activeServer) return <Placeholder />;
  if (!activeServer) {
    return error ? (
      <LoadFailed
        onRetry={() => void queryClient.refetchQueries({ queryKey: serverQueryKeys.list() })}
      />
    ) : (
      <Component key={key} serverId={null} />
    );
  }
  if (!data) return isError ? <LoadFailed onRetry={() => void refetch()} /> : <Placeholder />;
  if (!data.modules.some(item => item.id === moduleId && item.active)) {
    // A cached "inactive" may be out of date; wait for the running refetch before leaving.
    return isFetching ? <Placeholder /> : toDashboard;
  }

  return <Component key={key} serverId={serverId} />;
}
