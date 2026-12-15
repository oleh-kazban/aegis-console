import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useNavigate, useSearch } from '@tanstack/react-router';
import { AlertTriangle, Code2, FileText, ShieldAlert } from 'lucide-react';

import type { ServerLogKind } from '@aegis/api-contracts';
import { type TabItem, Tabs } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';
import { useActiveServer } from '@aegis/web/core';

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

export function LogsView({ kind }: LogsViewProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { serverId?: string; file?: string };
  const { activeServer, servers, isLoading } = useActiveServer();
  const [createOpen, setCreateOpen] = useState(false);

  const tabItems: TabItem[] = [
    { id: 'rpt', label: t('logs.tabs.rpt'), icon: <FileText className="h-4 w-4" /> },
    { id: 'adm', label: t('logs.tabs.adm'), icon: <ShieldAlert className="h-4 w-4" /> },
    { id: 'script', label: t('logs.tabs.script'), icon: <Code2 className="h-4 w-4" /> },
    { id: 'crash', label: t('logs.tabs.crash'), icon: <AlertTriangle className="h-4 w-4" /> },
  ];

  const handleTabChange = (nextKind: string) => {
    const targetKind = nextKind as ServerLogKind;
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

  const header = (
    <header className="flex flex-col gap-1">
      <h1 className="text-2xl font-semibold tracking-tight text-[var(--color-text-main)]">
        {t('logs.title')}
      </h1>
      <p className="text-sm text-[var(--color-text-muted)]">{t('logs.subtitle')}</p>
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
        <Tabs variant="underline" value={kind} onChange={handleTabChange} items={tabItems} />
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
