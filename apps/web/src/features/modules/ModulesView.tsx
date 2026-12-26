import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { apiClient } from '@aegis/api-client';
import { type ModuleState, moduleStateSchema, type ServerModuleDto } from '@aegis/api-contracts';
import { Card, EmptyState, Select, Skeleton, Tag } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';
import { notifyApiError, notifySuccess, serverQueries, useActiveServer } from '@aegis/web/core';

import { findModule, hasModules, localized } from '../../core/modules/module-registry';
import { modules } from '../../modules.generated';

import { invalidateModuleState } from './module-cache';
import { ModulesLoadError } from './ModulesLoadError';

function NoModules() {
  const { t } = useTranslation();
  return (
    <EmptyState
      titleAs="h2"
      title={t('modules.page.empty.title')}
      description={t('modules.page.empty.description')}
    />
  );
}

function ModuleRow({ serverId, item }: { serverId: string; item: ServerModuleDto }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const manifest = findModule(item.id)?.manifest;
  const name = manifest ? localized(manifest.name, i18n.language) : item.id;

  const mutation = useMutation({
    mutationFn: (state: ModuleState) =>
      apiClient.serverModules.setState(serverId, item.id, { state }),
    onSuccess: (_, state) => {
      notifySuccess('MODULE_STATE_SAVED', { name, state: t(`modules.page.states.${state}`) });
    },
    onError: error => {
      notifyApiError(error, t('modules.page.saveFailed'));
    },
    // Returned, so the control stays disabled until the stored state is back.
    onSettled: () => invalidateModuleState(queryClient, serverId),
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasPending = useRef(false);
  useEffect(() => {
    // Disabling the control drops focus; give it back unless the user moved it elsewhere.
    if (wasPending.current && !mutation.isPending && document.activeElement === document.body) {
      triggerRef.current?.focus();
    }
    wasPending.current = mutation.isPending;
  }, [mutation.isPending]);

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1.5">
        <h2 className="text-sm font-semibold text-[var(--color-text-main)] wrap-anywhere">
          {name}
        </h2>
        {manifest?.requires.addons.length !== 0 && (
          <Tag color={item.detected ? 'success' : 'default'}>
            {item.detected ? t('modules.page.detected') : t('modules.page.notDetected')}
          </Tag>
        )}
      </div>
      <Select<ModuleState>
        ref={triggerRef}
        aria-label={t('modules.page.controlLabel', { name })}
        containerClassName="w-full sm:w-36"
        options={moduleStateSchema.options.map(value => ({
          value,
          label: t(`modules.page.states.${value}`),
        }))}
        value={mutation.isPending ? mutation.variables : item.state}
        disabled={mutation.isPending}
        onChange={value => {
          // Select reports the current value too.
          if (value !== null && value !== item.state) mutation.mutate(value);
        }}
      />
    </li>
  );
}

function ModuleListSkeleton() {
  const { t } = useTranslation();
  return (
    <Card>
      <ul className="divide-y divide-[var(--color-border)]">
        {modules.map(({ manifest }, index) => (
          <li
            key={manifest.id}
            className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1.5">
              <Skeleton width={160} decorative={index > 0} aria-label={t('modules.page.loading')} />
              {manifest.requires.addons.length > 0 && (
                <Skeleton width={96} height={24} decorative />
              )}
            </div>
            <Skeleton decorative className="h-9 w-full sm:w-36" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ModuleList({ serverId }: { serverId: string }) {
  const { data, isError, refetch } = useQuery(serverQueries.modules(serverId));

  if (!data) {
    return isError ? <ModulesLoadError onRetry={() => void refetch()} /> : <ModuleListSkeleton />;
  }
  if (data.modules.length === 0) return <NoModules />;
  return (
    <Card>
      <ul className="divide-y divide-[var(--color-border)]">
        {data.modules.map(item => (
          <ModuleRow key={item.id} serverId={serverId} item={item} />
        ))}
      </ul>
    </Card>
  );
}

/** Modules settings page (DSM-00395): Auto, On or Off per module for the active server. */
export function ModulesView() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeServer, isLoading } = useActiveServer();
  const inBuild = hasModules();

  if (inBuild && isLoading && !activeServer) {
    return (
      <PageContainer>
        <div className="h-48 animate-pulse rounded-2xl bg-[var(--color-surface-subtle)]" />
      </PageContainer>
    );
  }

  let content = <NoModules />;
  if (inBuild) {
    content = activeServer ? (
      <ModuleList key={activeServer.id} serverId={activeServer.id} />
    ) : (
      <EmptyServersState onAddServer={() => void navigate({ to: '/settings/server' })} />
    );
  }

  return (
    <PageContainer>
      <div className="space-y-6">
        <div className="border-b border-[var(--color-border)] pb-6">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('modules.page.title')}
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            {t('modules.page.subtitle')}
          </p>
        </div>
        {content}
      </div>
    </PageContainer>
  );
}
