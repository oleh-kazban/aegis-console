import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import type { ModPresetDto, ServerModDto } from '@aegis/api-contracts';
import { Button, Checkbox, Modal, Notice, Tag } from '@aegis/ui';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { sanitizePresetFilename } from './ExportPresetModal.utils';

export interface ExportPresetModalProps {
  isOpen: boolean;
  serverName: string;
  serverId: string;
  mods?: ServerModDto[];
  onClose: () => void;
}

function downloadPresetFile(preset: ModPresetDto, filename: string): void {
  const blob = new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  // Delayed revocation avoids destroying the blob while native "Save As" dialog is open
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function ExportPresetDialog({
  serverName,
  serverId,
  mods = [],
  onClose,
}: Omit<ExportPresetModalProps, 'isOpen'>) {
  const { t } = useTranslation();
  const [includeDisabled, setIncludeDisabled] = useState(false);

  // The server builds the preset so the downloaded file always matches what is stored.
  const exportMutation = useMutation({
    mutationFn: async () => {
      const preset = await apiClient.mods.exportPreset(serverId, { includeDisabled });
      const filename = sanitizePresetFilename(serverName);
      downloadPresetFile(preset, filename);
      return { preset, filename };
    },
    onSuccess: ({ preset, filename }) => {
      notifySuccess('MOD_PRESET_EXPORTED', {
        count: preset.steamWsMods.length + preset.steamWsServerMods.length,
        filename,
      });
      onClose();
    },
    onError: err => notifyApiError(err, t('mods.export.failed')),
  });

  const workshopMods = useMemo(() => {
    return mods
      .filter(m => m.sourceType === 'workshop' && Boolean(m.workshopId))
      .sort((a, b) => a.loadOrder - b.loadOrder);
  }, [mods]);

  const eligibleMods = useMemo(() => {
    if (includeDisabled) {
      return workshopMods;
    }
    return workshopMods.filter(m => m.enabled);
  }, [workshopMods, includeDisabled]);

  const { clientMods, serverOnlyMods } = useMemo(() => {
    const client: ServerModDto[] = [];
    const serverOnly: ServerModDto[] = [];
    for (const mod of eligibleMods) {
      if (mod.loadTarget === 'server_only') {
        serverOnly.push(mod);
      } else {
        client.push(mod);
      }
    }
    return { clientMods: client, serverOnlyMods: serverOnly };
  }, [eligibleMods]);

  return (
    <Modal
      size="lg"
      title={t('mods.export.title')}
      description={t('mods.export.description')}
      icon={
        <div className="p-2 rounded-lg bg-[var(--color-primary-light)] text-[var(--color-primary)]">
          <Download className="w-5 h-5" />
        </div>
      }
      isBusy={exportMutation.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button
            variant="primary"
            type="button"
            leftIcon={Download}
            disabled={eligibleMods.length === 0}
            isLoading={exportMutation.isPending}
            onClick={() => exportMutation.mutate()}
          >
            {t('mods.export.download')}
          </Button>
        </>
      }
    >
      <div className="space-y-5 text-left">
        <div className="p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] space-y-2">
          <Checkbox
            id="include-disabled-mods"
            label={t('mods.export.includeDisabled')}
            checked={includeDisabled}
            onChange={e => setIncludeDisabled(e.target.checked)}
          />
          <p className="text-caption text-[var(--color-text-muted)] pl-6">
            {t('mods.export.includeDisabledHint')}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
            <span className="text-[var(--color-text-muted)] block text-caption">
              {t('mods.export.total')}
            </span>
            <span className="font-semibold text-[var(--color-text-main)]">
              {eligibleMods.length}
            </span>
          </div>
          <div className="p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
            <span className="text-[var(--color-text-muted)] block text-caption">
              {t('mods.targets.clientServer')}
            </span>
            <span className="font-semibold text-[var(--color-text-main)]">{clientMods.length}</span>
          </div>
          <div className="p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
            <span className="text-[var(--color-text-muted)] block text-caption">
              {t('mods.targets.serverOnlyTag')}
            </span>
            <span className="font-semibold text-[var(--color-text-main)]">
              {serverOnlyMods.length}
            </span>
          </div>
        </div>

        {eligibleMods.length === 0 ? (
          <Notice variant="info" title={t('mods.export.emptyTitle')}>
            {t('mods.export.emptyBody')}
          </Notice>
        ) : (
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-[var(--color-text-main)]">
              {t('mods.export.listTitle', { total: eligibleMods.length })}
            </span>
            <div className="max-h-56 overflow-y-auto divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
              {eligibleMods.map(mod => {
                const isServerOnly = mod.loadTarget === 'server_only';
                const meta = {
                  id: mod.workshopId,
                  target: isServerOnly
                    ? t('mods.targets.serverOnly')
                    : t('mods.targets.clientServer'),
                };
                return (
                  <div
                    key={mod.id}
                    className="flex items-center justify-between p-2.5 text-xs gap-3"
                  >
                    <div className="flex flex-col min-w-0 text-left">
                      <span className="font-medium text-[var(--color-text-main)] truncate">
                        {mod.name}
                      </span>
                      <span className="text-caption text-[var(--color-text-muted)]">
                        {mod.enabled
                          ? t('mods.itemMeta', meta)
                          : t('mods.export.itemMetaDisabled', meta)}
                      </span>
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      {!mod.enabled && <Tag color="warning">{t('mods.export.disabled')}</Tag>}
                      <Tag color={isServerOnly ? 'primary' : 'default'}>
                        {isServerOnly
                          ? t('mods.targets.serverOnlyTag')
                          : t('mods.targets.clientServer')}
                      </Tag>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function ExportPresetModal({
  isOpen,
  serverName,
  serverId,
  mods,
  onClose,
}: ExportPresetModalProps) {
  if (!isOpen) return null;

  return (
    <ExportPresetDialog serverName={serverName} serverId={serverId} mods={mods} onClose={onClose} />
  );
}
