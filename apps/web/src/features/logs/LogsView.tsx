import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { AlertTriangle, Code2, FileText, HardDrive, ShieldAlert } from 'lucide-react';

import type { ServerLogKind } from '@aegis/api-contracts';
import { formatFileSize, type TabItem, Tabs } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';
import { serverQueries, useActiveServer } from '@aegis/web/core';

import { CreateServerModal } from '../server-settings';

import { LogsPanel } from './LogsPanel';

export interface LogsViewProps {
  kind: ServerLogKind;
}

const KIND_ROUTES: Record<
  ServerLogKind,
  '/logs/rpt' | '/logs/adm' | '/logs/script' | '/logs/crash'
> = {
  rpt: '/logs/rpt',
  adm: '/logs/adm',
  script: '/logs/script',
  crash: '/logs/crash',
};

// Each log tab is its own route, so the view remounts and the focused tab has to be focused again.
let restoreTabFocus = false;

export function LogsView({ kind }: LogsViewProps) {
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!restoreTabFocus) return;
    restoreTabFocus = false;
    tabsRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }, []);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { serverId?: string; file?: string };
  const { activeServer, servers, isLoading } = useActiveServer();
  const [createOpen, setCreateOpen] = useState(false);
  const storageQuery = useQuery(serverQueries.logStorage(activeServer?.id ?? ''));

  const tabItems: TabItem[] = [
    { id: 'rpt', label: t('logs.tabs.rpt'), icon: <FileText className="h-4 w-4" /> },
    { id: 'adm', label: t('logs.tabs.adm'), icon: <ShieldAlert className="h-4 w-4" /> },
    { id: 'script', label: t('logs.tabs.script'), icon: <Code2 className="h-4 w-4" /> },
    { id: 'crash', label: t('logs.tabs.crash'), icon: <AlertTriangle className="h-4 w-4" /> },
  ];

  const handleTabChange = (nextKind: string) => {
    const targetKind = nextKind as ServerLogKind;
    restoreTabFocus =
      targetKind !== kind && (tabsRef.current?.contains(document.activeElement) ?? false);
    void navigate({
      to: KIND_ROUTES[targetKind],
      search: search.serverId ? { serverId: search.serverId } : {},
    });
  };

  const handleSelectFile = (nextFile: string | undefined) => {
    void navigate({
      to: KIND_ROUTES[kind],
      search: {
        ...(search.serverId ? { serverId: search.serverId } : {}),
        ...(nextFile ? { file: nextFile } : {}),
      },
      replace: true,
    });
  };

  const totalFiles =
    storageQuery.data !== undefined
      ? storageQuery.data.hot.fileCount + storageQuery.data.archives.fileCount
      : null;

  const header = (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--color-text-main)]">
          {t('logs.title')}
        </h1>
        <p className="text-sm text-[var(--color-text-muted)]">{t('logs.subtitle')}</p>
      </div>
      {activeServer && storageQuery.data && totalFiles !== null && (
        <Link
          to="/maintenance"
          hash="log-retention"
          search={search.serverId ? { serverId: search.serverId } : {}}
          title={t('logs.storageBadge.tooltip')}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-1 text-xs font-medium tabular-nums text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-text-main)]"
        >
          <HardDrive className="h-3.5 w-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />
          <span>
            {t('logs.storageBadge.label', {
              count: totalFiles,
              size: formatFileSize(storageQuery.data.totalBytes),
            })}
          </span>
        </Link>
      )}
    </header>
  );

  if (!isLoading && servers.length === 0) {
    return (
      <PageContainer>
        <div className="flex flex-col gap-6">
          {header}
          <EmptyServersState onAddServer={() => setCreateOpen(true)} />
          <CreateServerModal isOpen={createOpen} onClose={() => setCreateOpen(false)} />
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="flex flex-col gap-4">
        {header}
        <Tabs
          ref={tabsRef}
          variant="underline"
          value={kind}
          onChange={handleTabChange}
          items={tabItems}
        />
        {activeServer && (
          <LogsPanel
            key={`${activeServer.id}:${kind}:${search.file ?? 'latest'}`}
            server={activeServer}
            kind={kind}
            selectedFile={search.file}
            onSelectFile={handleSelectFile}
          />
        )}
      </div>
    </PageContainer>
  );
}
