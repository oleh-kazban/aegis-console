import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Check, Copy, Terminal } from 'lucide-react';

import type { LaunchParamsPreviewDto } from '@aegis/api-contracts';
import { Button, Card, Notice } from '@aegis/ui';
import { notifyError } from '@aegis/web/core/notifications/notify';

export interface LaunchParamsPreviewCardProps {
  launchPreview: LaunchParamsPreviewDto;
}

function CopyableFlagRow({
  label,
  value,
  emptyLabel,
}: {
  label: string;
  value: string;
  emptyLabel: string;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!value) return;
    try {
      // navigator.clipboard is missing outside a secure context (plain HTTP): that throws too.
      await navigator.clipboard.writeText(value);
    } catch {
      notifyError(t('common.errors.copyFailed'));
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="min-w-0 flex flex-col space-y-1.5">
      <div className="flex min-h-9 items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--color-text-secondary)]">{label}</span>
        {value && (
          <Button
            variant="ghost"
            leftIcon={copied ? Check : Copy}
            onClick={() => {
              void handleCopy();
            }}
          >
            {copied ? t('mods.launch.copied') : t('common.actions.copy')}
          </Button>
        )}
      </div>
      <pre className="flex-1 w-full overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3.5 py-2.5 font-mono text-xs text-[var(--color-text-main)]">
        {value || emptyLabel}
      </pre>
    </div>
  );
}

export function LaunchParamsPreviewCard({ launchPreview }: LaunchParamsPreviewCardProps) {
  const { t } = useTranslation();
  const [copiedAll, setCopiedAll] = useState(false);
  const combinedText = launchPreview.combinedArgs.join(' ');

  const handleCopyCombined = async () => {
    if (!combinedText) return;
    try {
      // navigator.clipboard is missing outside a secure context (plain HTTP): that throws too.
      await navigator.clipboard.writeText(combinedText);
    } catch {
      notifyError(t('common.errors.copyFailed'));
      return;
    }
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1800);
  };

  return (
    <Card
      title={t('mods.launch.title')}
      subtitle={t('mods.launch.subtitle')}
      actions={
        combinedText ? (
          <Button
            variant="secondary"
            leftIcon={copiedAll ? Check : Terminal}
            onClick={() => {
              void handleCopyCombined();
            }}
          >
            {copiedAll ? t('mods.launch.copiedAll') : t('mods.launch.copyAll')}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {launchPreview.missingFolderCount > 0 && (
          <Notice variant="warning" title={t('mods.launch.missingTitle')}>
            <Trans
              t={t}
              i18nKey="mods.launch.missing"
              count={launchPreview.missingFolderCount}
              components={{ code: <code className="font-mono" /> }}
            />
          </Notice>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <CopyableFlagRow
            label={t('mods.launch.clientServer')}
            value={launchPreview.modFlag}
            emptyLabel={t('mods.launch.clientServerEmpty')}
          />
          <CopyableFlagRow
            label={t('mods.launch.serverOnly')}
            value={launchPreview.serverModFlag}
            emptyLabel={t('mods.launch.serverOnlyEmpty')}
          />
        </div>
      </div>
    </Card>
  );
}
