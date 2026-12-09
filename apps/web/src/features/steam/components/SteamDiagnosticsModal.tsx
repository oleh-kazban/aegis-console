import { useTranslation } from 'react-i18next';

import { CheckCircle2, MinusCircle, Terminal, XCircle } from 'lucide-react';

import {
  STEAM_STORAGE_WARNING_FREE_BYTES,
  type SteamDiagnosticsResultDto,
} from '@aegis/api-contracts';
import { Button, Loader, Modal, StatusTag, Tag } from '@aegis/ui';
import { i18n } from '@aegis/web/core/i18n';

export interface SteamDiagnosticsModalProps {
  isOpen: boolean;
  result: SteamDiagnosticsResultDto | null;
  isLoading: boolean;
  onClose: () => void;
  /** Folders unset in the loaded settings; their cards say so instead of "Locked". */
  notConfigured?: { workshop: boolean; meta: boolean };
}

function formatFree(bytes: number | null) {
  if (bytes === null) return i18n.t('steam.diagnostics.unknown');
  const gb = bytes / 1024 ** 3;
  return i18n.t('steam.diagnostics.free', { value: gb.toFixed(2) });
}

function describeWorkshopSpace(freeBytes: number | null): string {
  if (freeBytes === null) return i18n.t('steam.diagnostics.spaceUnknown');
  return freeBytes < STEAM_STORAGE_WARNING_FREE_BYTES
    ? i18n.t('steam.diagnostics.spaceLow')
    : i18n.t('steam.diagnostics.spaceHealthy');
}

function ValidityIcon({ isValid }: { isValid: boolean | null }) {
  if (isValid === null) return <MinusCircle className="w-4 h-4 text-[var(--color-text-muted)]" />;
  if (isValid) return <CheckCircle2 className="w-4 h-4 text-[var(--color-success)]" />;
  return <XCircle className="w-4 h-4 text-[var(--color-danger)]" />;
}

function describeNetwork(connectionSuccess: boolean | null): string {
  if (connectionSuccess === null) return i18n.t('steam.diagnostics.networkNotChecked');
  return connectionSuccess
    ? i18n.t('steam.diagnostics.networkOk')
    : i18n.t('steam.diagnostics.networkFailed');
}

function DiagnosticMetricCard({
  title,
  isValid,
  mainText,
  subText,
}: {
  title: string;
  /** null = not checked: neutral icon. */
  isValid: boolean | null;
  mainText: string;
  subText?: string;
}) {
  return (
    <div className="p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--color-text-muted)]">{title}</span>
        <ValidityIcon isValid={isValid} />
      </div>
      <p className="text-sm font-medium text-[var(--color-text-main)]">{mainText}</p>
      {subText && <p className="text-xs text-[var(--color-text-muted)] font-mono">{subText}</p>}
    </div>
  );
}

function StorageMetricCard({
  title,
  isWritable,
  freeBytes,
  description,
  notConfigured = false,
}: {
  title: string;
  isWritable: boolean;
  freeBytes: number | null;
  description: string;
  notConfigured?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--color-text-muted)]">{title}</span>
        {notConfigured ? (
          <Tag variant="subtle" color="default">
            {t('steam.diagnostics.notConfigured')}
          </Tag>
        ) : (
          <Tag variant="subtle" color={isWritable ? 'success' : 'danger'}>
            {isWritable ? t('steam.diagnostics.writable') : t('steam.diagnostics.locked')}
          </Tag>
        )}
      </div>
      <p className="text-sm font-medium text-[var(--color-text-main)]">
        {notConfigured ? t('steam.diagnostics.notConfiguredMain') : formatFree(freeBytes)}
      </p>
      <p className="text-xs text-[var(--color-text-muted)]">
        {notConfigured ? t('steam.diagnostics.notConfiguredHint') : description}
      </p>
    </div>
  );
}

function DiagnosticLogsViewer({ logs }: { logs: string[] }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1">
      <span className="block text-xs font-semibold text-[var(--color-text-muted)] uppercase tracking-wider">
        {t('steam.diagnostics.log')}
      </span>
      <div className="h-48 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 font-mono text-xs text-[var(--color-text-main)] space-y-1">
        {logs.length === 0 ? (
          <p className="text-[var(--color-text-muted)] italic">{t('steam.diagnostics.noLog')}</p>
        ) : (
          logs.map((line, idx) => (
            <div key={idx} className="whitespace-pre-wrap break-all">
              {line}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function SteamDiagnosticsDialog({
  result,
  isLoading,
  onClose,
  notConfigured,
}: Omit<SteamDiagnosticsModalProps, 'isOpen'>) {
  const { t } = useTranslation();
  return (
    <Modal
      size="lg"
      title={t('steam.diagnostics.title')}
      description={t('steam.diagnostics.description')}
      icon={
        <div className="p-2 rounded-lg bg-[var(--color-primary-light)] text-[var(--color-primary)]">
          <Terminal className="w-5 h-5" />
        </div>
      }
      isBusy={isLoading}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t('common.actions.close')}
        </Button>
      }
    >
      <div className="space-y-5">
        {isLoading && (
          <div className="py-12 flex flex-col items-center justify-center space-y-3">
            <Loader decorative size="lg" className="text-[var(--color-primary)]" />
            <p className="text-sm text-[var(--color-text-muted)]">
              {t('steam.diagnostics.running')}
            </p>
          </div>
        )}

        {!isLoading && result && (
          <div className="space-y-4">
            <div className="flex items-center justify-between p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-hover)]">
              <span className="text-sm font-medium text-[var(--color-text-main)]">
                {t('steam.diagnostics.overall')}
              </span>
              <StatusTag
                status={result.success ? 'online' : 'danger'}
                label={
                  result.success ? t('steam.diagnostics.passed') : t('steam.diagnostics.issues')
                }
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <DiagnosticMetricCard
                title={t('steam.diagnostics.binary')}
                isValid={result.steamCmdValid}
                mainText={
                  result.steamCmdValid
                    ? t('steam.diagnostics.binaryOk')
                    : t('steam.diagnostics.binaryMissing')
                }
                subText={
                  result.steamCmdVersion
                    ? t('steam.diagnostics.build', { version: result.steamCmdVersion })
                    : undefined
                }
              />

              <DiagnosticMetricCard
                title={t('steam.diagnostics.network')}
                isValid={result.connectionSuccess}
                mainText={describeNetwork(result.connectionSuccess)}
                subText={
                  result.latencyMs !== undefined
                    ? t('steam.diagnostics.latency', { ms: result.latencyMs })
                    : undefined
                }
              />

              <StorageMetricCard
                title={t('steam.diagnostics.workshopStorage')}
                isWritable={result.workshopPathWritable}
                freeBytes={result.workshopFreeBytes}
                description={describeWorkshopSpace(result.workshopFreeBytes)}
                notConfigured={notConfigured?.workshop}
              />

              <StorageMetricCard
                title={t('steam.diagnostics.metaStorage')}
                isWritable={result.metaPathWritable}
                freeBytes={result.metaFreeBytes}
                description={t('steam.diagnostics.metaDescription')}
                notConfigured={notConfigured?.meta}
              />
            </div>

            <DiagnosticLogsViewer logs={result.logs} />
          </div>
        )}

        {!isLoading && !result && (
          <p className="text-sm text-[var(--color-text-muted)] py-6 text-center">
            {t('steam.diagnostics.noData')}
          </p>
        )}
      </div>
    </Modal>
  );
}

export function SteamDiagnosticsModal({
  isOpen,
  result,
  isLoading,
  onClose,
  notConfigured,
}: SteamDiagnosticsModalProps) {
  if (!isOpen) return null;
  return (
    <SteamDiagnosticsDialog
      result={result}
      isLoading={isLoading}
      onClose={onClose}
      notConfigured={notConfigured}
    />
  );
}
