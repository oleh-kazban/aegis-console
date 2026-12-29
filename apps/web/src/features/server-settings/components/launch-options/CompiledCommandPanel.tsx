import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Link } from '@tanstack/react-router';
import { Check, Copy } from 'lucide-react';

import type { LaunchArgSource, LaunchCommandDto } from '@aegis/api-contracts';
import { Button, Notice, Tag } from '@aegis/ui';
import { notifyError } from '@aegis/web/core/notifications/notify';

export interface CompiledCommandPanelProps {
  command: LaunchCommandDto;
  /** True while the form differs from the saved server; the preview then shows unsaved values. */
  isUnsaved: boolean;
}

const SOURCE_COLOR: Record<LaunchArgSource, 'default' | 'info' | 'primary'> = {
  managed: 'default',
  mods: 'info',
  operator: 'primary',
};

const COPIED_RESET_MS = 1800;

export function CompiledCommandPanel({ command, isUnsaved }: CompiledCommandPanelProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    },
    [],
  );

  const handleCopy = async () => {
    try {
      // navigator.clipboard is missing outside a secure context (plain HTTP): that throws too.
      await navigator.clipboard.writeText(command.commandLine);
    } catch {
      notifyError(t('common.errors.copyFailed'));
      return;
    }
    setCopied(true);
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = setTimeout(() => setCopied(false), COPIED_RESET_MS);
  };

  const errors = command.issues.filter(issue => issue.severity === 'error');
  const warnings = command.issues.filter(issue => issue.severity === 'warning');

  return (
    <section aria-label={t('serverSettings.command.region')} className="space-y-3">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[var(--color-text-secondary)]">
            {t('serverSettings.command.heading')}
          </span>
          {isUnsaved && (
            <Tag variant="subtle" color="warning">
              {t('serverSettings.command.unsaved')}
            </Tag>
          )}
        </div>
        {command.ready && (
          <Button
            variant="ghost"
            leftIcon={copied ? Check : Copy}
            onClick={() => {
              void handleCopy();
            }}
          >
            {copied ? t('serverSettings.command.copied') : t('common.actions.copy')}
          </Button>
        )}
      </div>

      {command.ready ? (
        <div className="space-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3.5 py-3">
          <p className="break-all font-mono text-xs text-[var(--color-text-main)]">
            {command.executable}
          </p>
          <ul aria-label={t('serverSettings.command.arguments')} className="space-y-1.5">
            {command.segments.map(segment => (
              <li key={segment.arg} className="flex min-w-0 items-center gap-2">
                <Tag variant="subtle" color={SOURCE_COLOR[segment.source]}>
                  {t(`serverSettings.command.sources.${segment.source}`)}
                </Tag>
                <code className="min-w-0 break-all font-mono text-xs text-[var(--color-text-main)]">
                  {segment.arg}
                </code>
              </li>
            ))}
          </ul>
          <p className="text-xs text-[var(--color-text-muted)]">
            <Trans
              i18nKey="serverSettings.command.workingDirectory"
              values={{ cwd: command.cwd }}
              components={{ cwd: <span className="break-all font-mono" /> }}
            />
          </p>
        </div>
      ) : (
        <Notice variant="danger" title={t('serverSettings.command.notLaunchable')}>
          <ul className="list-disc space-y-1 pl-4">
            {errors.map(issue => (
              <li key={`${issue.code}-${issue.message}`}>
                {issue.message}
                {issue.code === 'LAUNCH_MOD_FOLDER_NOT_FOUND' && (
                  <>
                    {' '}
                    <Link to="/mods" search className="font-semibold underline">
                      {t('serverSettings.command.openMods')}
                    </Link>
                  </>
                )}
                {issue.details && (
                  <details className="mt-1">
                    <summary className="cursor-pointer">
                      {t('serverSettings.command.details')}
                    </summary>
                    <ul className="list-disc space-y-1 pl-4">
                      {issue.details.map((detail, index) => (
                        <li key={`${index}-${detail}`}>{detail}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Notice>
      )}

      {warnings.length > 0 && (
        <Notice variant="warning" title={t('serverSettings.command.review')}>
          <ul className="list-disc space-y-1 pl-4">
            {warnings.map(issue => (
              <li key={issue.code}>{issue.message}</li>
            ))}
          </ul>
        </Notice>
      )}
    </section>
  );
}
