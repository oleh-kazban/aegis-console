import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Map as MapIcon, Trash2, Upload } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import type { MapPackManifestDto } from '@aegis/api-contracts';
import { Button, Confirmation, FileUploader, Modal } from '@aegis/ui';
import { notifyApiError, notifySuccess } from '@aegis/web/core';

import { worldQueries, worldQueryKeys } from '../world.queries';

const MAX_PACK_BYTES = 250 * 1024 * 1024;

export interface ImportMapPackModalProps {
  packs: MapPackManifestDto[];
  onImported?: (mapId: string) => void;
  onClose: () => void;
}

export function ImportMapPackModal({ packs, onImported, onClose }: ImportMapPackModalProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [packToDelete, setPackToDelete] = useState<MapPackManifestDto | null>(null);

  const importMutation = useMutation({
    mutationFn: (file: File) => apiClient.maps.importPack(file),
    onSuccess: result => {
      void queryClient.invalidateQueries({ queryKey: worldQueryKeys.all });
      notifySuccess('MAP_PACK_IMPORTED', {
        name: result.map.displayName,
        tiles: result.tilesCount,
      });
      setSelectedFile(null);
      onImported?.(result.map.id);
      onClose();
    },
    onError: err => {
      notifyApiError(err, t('world.mapPacks.importError'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (mapId: string) => apiClient.maps.remove(mapId),
    onSuccess: (_, mapId) => {
      // Drop the pack before refetching, so no page asks for the deleted pack's landmarks.
      queryClient.setQueryData(
        worldQueries.mapPacks().queryKey,
        old => old && { ...old, maps: old.maps.filter(pack => pack.id !== mapId) },
      );
      queryClient.removeQueries({ queryKey: worldQueryKeys.landmarks(mapId) });
      void queryClient.invalidateQueries({ queryKey: worldQueryKeys.all });
      notifySuccess('MAP_PACK_DELETED');
      setPackToDelete(null);
    },
    onError: err => {
      notifyApiError(err, t('world.mapPacks.deleteError'));
      setPackToDelete(null);
    },
  });

  const isBusy = importMutation.isPending || deleteMutation.isPending;

  return (
    <Modal
      title={t('world.mapPacks.modalTitle')}
      description={t('world.mapPacks.modalDescription')}
      isBusy={isBusy}
      onClose={onClose}
    >
      <div className="space-y-6">
        <div className="space-y-3">
          <FileUploader
            accept=".zip,application/zip"
            maxSizeBytes={MAX_PACK_BYTES}
            value={selectedFile}
            error={fileError ?? undefined}
            disabled={isBusy}
            onChange={file => {
              setSelectedFile(file);
              setFileError(null);
            }}
            onError={err => setFileError(err.message)}
          />
          <p className="text-xs text-[var(--color-text-secondary)]">
            {t('world.mapPacks.replaceHint')}
          </p>
          <div className="flex justify-end">
            <Button
              variant="primary"
              disabled={!selectedFile || isBusy}
              isLoading={importMutation.isPending}
              leftIcon={Upload}
              onClick={() => {
                if (selectedFile) {
                  importMutation.mutate(selectedFile);
                }
              }}
            >
              {t('world.mapPacks.uploadButton')}
            </Button>
          </div>
        </div>

        <div className="border-t border-[var(--color-border)] pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">
            {t('world.mapPacks.installedTitle', { count: packs.length })}
          </h3>
          {packs.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
              {t('world.mapPacks.noneInstalled')}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
              {packs.map(pack => (
                <li
                  key={pack.id}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <MapIcon className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[var(--color-text-main)]">
                        {pack.displayName}
                        {pack.source?.dayzMinorVersion && (
                          <span className="ml-2 rounded bg-[var(--color-surface-subtle)] px-1.5 py-0.5 font-mono text-xs text-[var(--color-text-secondary)]">
                            {t('world.import.version', { version: pack.source.dayzMinorVersion })}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-[var(--color-text-secondary)] tabular-nums">
                        {t('world.import.packMeta', {
                          id: pack.id,
                          size: (pack.worldSizeMeters / 1000).toFixed(2),
                          layers: pack.layers.map(l => l.label).join(', '),
                          min: pack.minZoom,
                          max: pack.maxZoom,
                        })}
                        {pack.generatedAt ? ` · ${pack.generatedAt.slice(0, 10)}` : ''}
                      </div>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    disabled={isBusy}
                    aria-label={t('world.mapPacks.deleteAria', { name: pack.displayName })}
                    icon={Trash2}
                    onClick={() => setPackToDelete(pack)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        {packToDelete && (
          <Confirmation
            variant="danger"
            title={t('world.import.deleteConfirm.title')}
            description={t('world.import.deleteConfirm.description', {
              name: packToDelete.displayName,
            })}
            confirmLabel={t('world.import.deleteConfirm.confirm')}
            isLoading={deleteMutation.isPending}
            onCancel={() => setPackToDelete(null)}
            onConfirm={() => deleteMutation.mutate(packToDelete.id)}
          />
        )}
      </div>
    </Modal>
  );
}
