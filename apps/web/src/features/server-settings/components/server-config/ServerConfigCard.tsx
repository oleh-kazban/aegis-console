import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ConfigRevisionSummaryDto } from '@aegis/api-contracts';
import { analyzeServerConfig } from '@aegis/dayz-config';
import { Button, Card, Confirmation, Notice, Skeleton, useDebounce } from '@aegis/ui';
import type { CodeEditorHandle } from '@aegis/ui/code-editor';
import { resolveApiErrorMessage, useUnsavedChangesGuard } from '@aegis/web/core';

import { ConfigCardActions } from './ConfigCardActions';
import { ConfigDiagnosticsList } from './ConfigDiagnosticsList';
import { ConfigLockBanner } from './ConfigLockBanner';
import { ConfigRevisionsPanel } from './ConfigRevisionsPanel';
import type { ConfigEditSession } from './server-config.types';
import {
  countDiagnostics,
  deriveEditorMode,
  formatConfigTimestamp,
  isSessionDirty,
  LIVE_DIAGNOSTICS_DEBOUNCE_MS,
  revisionSourceLabel,
} from './server-config.utils';
import { useConfigEditSession } from './useConfigEditSession';

const CodeEditor = lazy(() => import('./code-editor.lazy'));

type ConfigCardDialog =
  | { kind: 'none' }
  | { kind: 'takeover'; holderName: string }
  | { kind: 'discard' }
  | { kind: 'restore'; revision: ConfigRevisionSummaryDto };

export interface ServerConfigCardProps {
  serverId: string;
  serverName: string;
  isServerRunning: boolean;
}

function resolveDisplayedText(session: ConfigEditSession, fileContent: string | null): string {
  if (session.status === 'editing') {
    return session.draft;
  }
  if (session.status === 'lost' && session.draft !== null) {
    return session.draft;
  }
  return fileContent ?? '';
}

export function ServerConfigCard({ serverId, serverName, isServerRunning }: ServerConfigCardProps) {
  const { t } = useTranslation();
  const edit = useConfigEditSession({ serverId, serverName });
  const editorRef = useRef<CodeEditorHandle>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [dialog, setDialog] = useState<ConfigCardDialog>({ kind: 'none' });

  const { configQuery, session, serverValidation, pendingAction, conflictStep } = edit;
  const config = configQuery.data;
  const displayedText = resolveDisplayedText(session, config?.content ?? null);
  const debouncedText = useDebounce(displayedText, LIVE_DIAGNOSTICS_DEBOUNCE_MS);
  const liveDiagnostics = useMemo(
    () => analyzeServerConfig(debouncedText).diagnostics,
    [debouncedText],
  );
  const mode = config ? deriveEditorMode(config, session, isServerRunning) : null;
  const isEditing = mode?.kind === 'editing';
  const wasEditingRef = useRef(false);

  useEffect(() => {
    if (isEditing && !wasEditingRef.current) {
      editorRef.current?.focus();
    }
    wasEditingRef.current = Boolean(isEditing);
  }, [isEditing]);

  const isServerResult = serverValidation?.content === displayedText;
  const diagnostics =
    serverValidation && isServerResult ? serverValidation.diagnostics : liveDiagnostics;
  const isDiagnosticsCurrent = isServerResult || debouncedText === displayedText;
  const hasBlockingErrors = isDiagnosticsCurrent && countDiagnostics(diagnostics).errors > 0;
  const isDirty = isSessionDirty(session);
  // Route change / tab close with an unsaved draft asks first (DSM-00138); Cancel keeps its own dialog.
  useUnsavedChangesGuard(isDirty);

  if (configQuery.isLoading) {
    return (
      <Card title="serverDZ.cfg" subtitle={t('serverSettings.config.subtitle')}>
        <Skeleton variant="rounded" height={448} />
      </Card>
    );
  }

  if (!config || !mode) {
    return (
      <Card title="serverDZ.cfg" subtitle={t('serverSettings.config.subtitle')}>
        <Notice
          variant="danger"
          title={t('serverSettings.config.loadErrorTitle')}
          action={
            <Button type="button" variant="secondary" onClick={() => void configQuery.refetch()}>
              {t('common.actions.retry')}
            </Button>
          }
        >
          {configQuery.error
            ? resolveApiErrorMessage(configQuery.error).description
            : t('serverSettings.config.loadErrorFallback')}
        </Notice>
      </Card>
    );
  }

  const currentHolderName = config.lock && !config.lock.heldByYou ? config.lock.holderName : null;
  const latestRevision = config.latestRevision;

  const handleDone = () => {
    if (isDirty) {
      setDialog({ kind: 'discard' });
      return;
    }
    edit.finishEditing();
  };

  const closeDialog = () => setDialog({ kind: 'none' });

  return (
    <Card
      title="serverDZ.cfg"
      subtitle={t('serverSettings.config.subtitleSourceOfTruth')}
      actions={
        <ConfigCardActions
          mode={mode}
          session={session}
          pendingAction={pendingAction}
          isDirty={isDirty}
          hasBlockingErrors={hasBlockingErrors}
          showHistory={showHistory}
          onToggleHistory={() => setShowHistory(prev => !prev)}
          onEdit={() => void edit.beginEditing()}
          onCreateFromTemplate={() => void edit.createFromTemplate()}
          onValidate={() => void edit.validate(displayedText)}
          onSave={() => void edit.save()}
          onDone={handleDone}
        />
      }
    >
      <div className="p-1 sm:p-2 space-y-4">
        <ConfigLockBanner
          mode={mode}
          currentHolderName={currentHolderName}
          isBusy={pendingAction !== null || session.status === 'acquiring'}
          onTakeOver={() => setDialog({ kind: 'takeover', holderName: currentHolderName ?? '' })}
          onDismissLockLost={edit.dismissLockLost}
        />

        {conflictStep !== 'none' && (
          <Notice
            variant="warning"
            title={t('serverSettings.config.conflictTitle')}
            action={
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pendingAction !== null}
                  isLoading={pendingAction === 'reload'}
                  onClick={() => void edit.reload()}
                >
                  {t('serverSettings.config.reload')}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  destructive
                  disabled={pendingAction !== null}
                  onClick={() => edit.setConflictStep('confirm-overwrite')}
                >
                  {t('serverSettings.config.overwrite')}
                </Button>
              </div>
            }
          >
            {t('serverSettings.config.conflictBody')}
          </Notice>
        )}

        {latestRevision && (
          <p className="text-xs text-[var(--color-text-muted)]">
            {latestRevision.authorName
              ? t('serverSettings.config.lastChangeBy', {
                  source: revisionSourceLabel(latestRevision.source),
                  author: latestRevision.authorName,
                })
              : t('serverSettings.config.lastChange', {
                  source: revisionSourceLabel(latestRevision.source),
                })}{' '}
            ·{' '}
            <time dateTime={latestRevision.createdAt}>
              {formatConfigTimestamp(latestRevision.createdAt)}
            </time>
          </p>
        )}

        {config.exists && (
          <>
            <Suspense fallback={<Skeleton variant="rounded" height={448} />}>
              <CodeEditor
                ref={editorRef}
                value={displayedText}
                onChange={edit.setDraft}
                language="bohemia-cfg"
                diagnostics={diagnostics}
                readOnly={!isEditing || pendingAction !== null}
                containerClassName="h-[28rem]"
                ariaLabel={t('serverSettings.config.editorLabel')}
              />
            </Suspense>

            <ConfigDiagnosticsList
              diagnostics={diagnostics}
              isServerResult={isServerResult}
              onSelectLine={line => editorRef.current?.revealLine(line)}
            />
          </>
        )}

        {showHistory && (
          <ConfigRevisionsPanel
            serverId={serverId}
            currentContent={displayedText}
            canRestore={isEditing}
            isRestoring={pendingAction === 'restore'}
            onRequestRestore={revision => setDialog({ kind: 'restore', revision })}
          />
        )}
      </div>

      {dialog.kind === 'takeover' && (
        <Confirmation
          variant="warning"
          title={t('serverSettings.config.takeoverTitle')}
          description={t('serverSettings.config.takeoverDescription', { name: dialog.holderName })}
          confirmLabel={t('serverSettings.config.takeOver')}
          onCancel={closeDialog}
          isLoading={pendingAction === 'takeover'}
          onConfirm={() => {
            void edit.takeOver().then(started => {
              if (started) closeDialog();
            });
          }}
        />
      )}

      {dialog.kind === 'discard' && (
        <Confirmation
          variant="danger"
          title={t('serverSettings.config.discardTitle')}
          description={t('serverSettings.config.discardDescription')}
          confirmLabel={t('serverSettings.config.discard')}
          onCancel={closeDialog}
          onConfirm={() => {
            closeDialog();
            edit.finishEditing();
          }}
        />
      )}

      {dialog.kind === 'restore' && (
        <Confirmation
          variant="warning"
          title={t('serverSettings.config.restoreTitle')}
          description={t('serverSettings.config.restoreDescription', {
            time: formatConfigTimestamp(dialog.revision.createdAt),
          })}
          confirmLabel={t('serverSettings.config.restore')}
          onCancel={closeDialog}
          isLoading={pendingAction === 'restore'}
          onConfirm={() => {
            void edit.restore(dialog.revision.id).then(restored => {
              if (restored) closeDialog();
            });
          }}
        />
      )}

      {conflictStep === 'confirm-overwrite' && (
        <Confirmation
          variant="danger"
          title={t('serverSettings.config.overwriteTitle')}
          description={t('serverSettings.config.overwriteDescription')}
          confirmLabel={t('serverSettings.config.overwrite')}
          onCancel={() => edit.setConflictStep('prompt')}
          isLoading={pendingAction === 'save'}
          onConfirm={() => void edit.overwrite()}
        />
      )}
    </Card>
  );
}
