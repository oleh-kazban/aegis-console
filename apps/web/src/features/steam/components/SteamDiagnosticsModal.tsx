import { CheckCircle2, Terminal, XCircle } from 'lucide-react';

import {
  STEAM_STORAGE_WARNING_FREE_BYTES,
  type SteamDiagnosticsResultDto,
} from '@aegis/api-contracts';
import { Button, Loader, Modal, StatusTag, Tag } from '@aegis/ui';

export interface SteamDiagnosticsModalProps {
  isOpen: boolean;
  result: SteamDiagnosticsResultDto | null;
  isLoading: boolean;
  onClose: () => void;
}

function formatFree(bytes: number | null) {
  if (bytes === null) return 'Unknown';
  const gb = bytes / 1024 ** 3;
  return `${gb.toFixed(2)} GB Free`;
}

function describeWorkshopSpace(freeBytes: number | null): string {
  if (freeBytes === null) return 'Free space unknown';
  return freeBytes < STEAM_STORAGE_WARNING_FREE_BYTES ? 'Storage capacity low' : 'Healthy space';
}

function DiagnosticMetricCard({
  title,
  isValid,
  mainText,
  subText,
}: {
  title: string;
  isValid: boolean;
  mainText: string;
  subText?: string;
}) {
  return (
    <div className="p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--color-text-muted)]">{title}</span>
        {isValid ? (
          <CheckCircle2 className="w-4 h-4 text-[var(--color-success)]" />
        ) : (
          <XCircle className="w-4 h-4 text-[var(--color-danger)]" />
        )}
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
}: {
  title: string;
  isWritable: boolean;
  freeBytes: number | null;
  description: string;
}) {
  return (
    <div className="p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--color-text-muted)]">{title}</span>
        <Tag variant="subtle" color={isWritable ? 'success' : 'danger'}>
          {isWritable ? 'Writable' : 'Locked'}
        </Tag>
      </div>
      <p className="text-sm font-medium text-[var(--color-text-main)]">{formatFree(freeBytes)}</p>
      <p className="text-xs text-[var(--color-text-muted)]">{description}</p>
    </div>
  );
}

function DiagnosticLogsViewer({ logs }: { logs: string[] }) {
  return (
    <div className="space-y-1">
      <span className="block text-xs font-semibold text-[var(--color-text-muted)] uppercase tracking-wider">
        SteamCMD Execution Log
      </span>
      <div className="h-48 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 font-mono text-xs text-[var(--color-text-main)] space-y-1">
        {logs.length === 0 ? (
          <p className="text-[var(--color-text-muted)] italic">No output logged.</p>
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
}: Omit<SteamDiagnosticsModalProps, 'isOpen'>) {
  return (
    <Modal
      size="lg"
      title="SteamCMD Diagnostics & Connectivity"
      description="Probe results for SteamCMD executable, storage volumes, and Valve CM network connectivity"
      icon={
        <div className="p-2 rounded-lg bg-[var(--color-primary-light)] text-[var(--color-primary)]">
          <Terminal className="w-5 h-5" />
        </div>
      }
      isBusy={isLoading}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-5">
        {isLoading && (
          <div className="py-12 flex flex-col items-center justify-center space-y-3">
            <Loader decorative size="lg" className="text-[var(--color-primary)]" />
            <p className="text-sm text-[var(--color-text-muted)]">
              Running SteamCMD diagnostic probe...
            </p>
          </div>
        )}

        {!isLoading && result && (
          <div className="space-y-4">
            <div className="flex items-center justify-between p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-hover)]">
              <span className="text-sm font-medium text-[var(--color-text-main)]">
                Overall Probe Status
              </span>
              <StatusTag
                status={result.success ? 'online' : 'danger'}
                label={result.success ? 'Diagnostics Passed' : 'Issues Detected'}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <DiagnosticMetricCard
                title="SteamCMD Binary"
                isValid={result.steamCmdValid}
                mainText={result.steamCmdValid ? 'Executable Verified' : 'Binary Not Found'}
                subText={result.steamCmdVersion ? `Build: ${result.steamCmdVersion}` : undefined}
              />

              <DiagnosticMetricCard
                title="Valve CM Network"
                isValid={result.connectionSuccess}
                mainText={
                  result.connectionSuccess ? 'Connected to Valve Public' : 'Connection Failed'
                }
                subText={
                  result.latencyMs !== undefined ? `Latency: ${result.latencyMs} ms` : undefined
                }
              />

              <StorageMetricCard
                title="Workshop Storage"
                isWritable={result.workshopPathWritable}
                freeBytes={result.workshopFreeBytes}
                description={describeWorkshopSpace(result.workshopFreeBytes)}
              />

              <StorageMetricCard
                title="Metadata Storage"
                isWritable={result.metaPathWritable}
                freeBytes={result.metaFreeBytes}
                description="VDF manifests & session tokens"
              />
            </div>

            <DiagnosticLogsViewer logs={result.logs} />
          </div>
        )}

        {!isLoading && !result && (
          <p className="text-sm text-[var(--color-text-muted)] py-6 text-center">
            No diagnostic data available.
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
}: SteamDiagnosticsModalProps) {
  if (!isOpen) return null;
  return <SteamDiagnosticsDialog result={result} isLoading={isLoading} onClose={onClose} />;
}
