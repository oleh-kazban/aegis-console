import { useMemo, useState } from 'react';

import { AlertCircle, Upload } from 'lucide-react';

import { MOD_IMPORT_MODE, type ModImportMode, type ServerModDto } from '@aegis/api-contracts';
import { Button, Confirmation, FileUploader, Modal, Notice, TabContent, Tabs } from '@aegis/ui';
import { useUnsavedChangesGuard } from '@aegis/web/core';

import { DiffPreview } from './import-mods/DiffPreview';
import { computeDiff, parseAndValidatePreset } from './import-mods/import-preset.utils';
import { StrategySelector } from './import-mods/StrategySelector';
import { useImportPreset } from './import-mods/useImportPreset';
import { usePresetFile } from './import-mods/usePresetFile';

export interface ImportModsModalProps {
  isOpen: boolean;
  serverId: string;
  installedMods?: ServerModDto[];
  installedWorkshopIds?: Set<string>;
  isServerLocked?: boolean;
  onClose: () => void;
}

const TAB_ITEMS = [
  { id: 'file', label: 'Upload File' },
  { id: 'json', label: 'Paste JSON' },
];

function useInstalledWorkshopIds(
  installedMods: ServerModDto[],
  installedWorkshopIds?: Set<string>,
): Set<string> {
  return useMemo(() => {
    if (installedWorkshopIds) return installedWorkshopIds;
    return new Set(
      installedMods.flatMap(m =>
        m.sourceType === 'workshop' && m.workshopId ? [m.workshopId] : [],
      ),
    );
  }, [installedMods, installedWorkshopIds]);
}

function ImportModsDialog({
  serverId,
  installedMods = [],
  installedWorkshopIds,
  isServerLocked = false,
  onClose,
}: Omit<ImportModsModalProps, 'isOpen'>) {
  const [activeTab, setActiveTab] = useState<'file' | 'json'>('file');
  const [strategy, setStrategy] = useState<ModImportMode>(MOD_IMPORT_MODE.MERGE);
  const [pastedText, setPastedText] = useState<string>('');
  const [isConfirmingReplace, setIsConfirmingReplace] = useState(false);

  const { importPreset, isPending, apiFieldErrors, clearApiFieldErrors } = useImportPreset({
    serverId,
    // Runs after the request resolves, so the guard below is already initialised.
    onImported: () => {
      releaseGuard();
      setIsConfirmingReplace(false);
      onClose();
    },
  });
  const { selectedFile, fileContent, fileReadError, handleFileChange } =
    usePresetFile(clearApiFieldErrors);

  const isDirty = Boolean(selectedFile || pastedText.trim());
  const { confirmDiscard, release: releaseGuard } = useUnsavedChangesGuard(isDirty);

  const activeRawText = activeTab === 'file' ? fileContent : pastedText;
  const parsed = useMemo(() => parseAndValidatePreset(activeRawText), [activeRawText]);
  const parsedPreset = activeTab === 'file' && fileReadError ? null : parsed.preset;
  const validationError = activeTab === 'file' && fileReadError ? fileReadError : parsed.error;

  const resolvedInstalledIds = useInstalledWorkshopIds(installedMods, installedWorkshopIds);
  const diff = useMemo(
    () => computeDiff(parsedPreset, installedMods, resolvedInstalledIds, strategy),
    [parsedPreset, installedMods, resolvedInstalledIds, strategy],
  );

  const requestClose = () => confirmDiscard(onClose);

  const submitImport = () => {
    if (!parsedPreset) return;
    importPreset({ preset: parsedPreset, mode: strategy });
  };

  const handleImportClick = () => {
    if (strategy === MOD_IMPORT_MODE.REPLACE && diff.removedCount > 0) {
      setIsConfirmingReplace(true);
      return;
    }
    submitImport();
  };

  const canSubmit = Boolean(parsedPreset) && !isPending && !isServerLocked;
  const apiErrorMessages = Object.entries(apiFieldErrors);

  return (
    <>
      <Modal
        size="lg"
        title="Import Mod Preset"
        description="Import a DayZ launcher JSON preset containing client and server workshop mods."
        icon={
          <div className="p-2 rounded-lg bg-[var(--color-primary-light)] text-[var(--color-primary)]">
            <Upload className="w-5 h-5" />
          </div>
        }
        isBusy={isPending}
        onClose={requestClose}
        footer={
          <>
            <Button variant="secondary" type="button" onClick={requestClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="button"
              isLoading={isPending}
              disabled={!canSubmit}
              title={isServerLocked ? 'Cannot import mods while server is active' : undefined}
              onClick={handleImportClick}
            >
              Import Preset
            </Button>
          </>
        }
      >
        <div className="space-y-5 text-left">
          {isServerLocked && (
            <Notice variant="warning" title="Server is Active — Mod Configuration Locked">
              Mod configuration cannot be modified while the server process is active. Stop the
              server to import presets.
            </Notice>
          )}

          <Tabs
            value={activeTab}
            onChange={val => setActiveTab(val as 'file' | 'json')}
            items={TAB_ITEMS}
            aria-label="Preset intake method"
          >
            <TabContent value="file">
              <div className="pt-2">
                <FileUploader
                  accept=".json"
                  maxSizeBytes={2 * 1024 * 1024}
                  label="Preset File (.json)"
                  helperText="Select or drop a DayZ launcher preset JSON file up to 2 MB."
                  disabled={isServerLocked}
                  value={selectedFile}
                  onChange={handleFileChange}
                />
              </div>
            </TabContent>
            <TabContent value="json">
              <div className="pt-2 space-y-1.5">
                <label
                  htmlFor="paste-preset-json"
                  className="block text-xs font-medium text-[var(--color-text-main)]"
                >
                  Preset JSON Content
                </label>
                <textarea
                  id="paste-preset-json"
                  rows={7}
                  value={pastedText}
                  aria-invalid={Boolean(validationError) || apiErrorMessages.length > 0}
                  onChange={e => {
                    clearApiFieldErrors();
                    setPastedText(e.target.value);
                  }}
                  placeholder='{\n  "steamWsMods": [\n    { "workshopId": "1559212036", "name": "CF" }\n  ],\n  "steamWsServerMods": []\n}'
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 font-mono text-xs text-[var(--color-text-main)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isServerLocked}
                />
              </div>
            </TabContent>
          </Tabs>

          {validationError && (
            <p
              role="alert"
              className="text-xs text-[var(--color-status-danger)] flex items-center gap-1.5"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{validationError}</span>
            </p>
          )}

          {apiErrorMessages.length > 0 && (
            <ul role="alert" className="space-y-1 text-xs text-[var(--color-status-danger)]">
              {apiErrorMessages.map(([field, message]) => (
                <li key={field} className="flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {field}: {message}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {parsedPreset && (
            <>
              <StrategySelector
                strategy={strategy}
                disabled={isServerLocked}
                onChange={setStrategy}
              />

              <DiffPreview preset={parsedPreset} diff={diff} strategy={strategy} />
            </>
          )}
        </div>
      </Modal>

      {isConfirmingReplace && (
        <Confirmation
          title="Replace Workshop Mods"
          description={`${diff.removedCount} Workshop mod(s) not in the preset will be removed from this server. Mods already installed keep their settings.`}
          variant="danger"
          confirmLabel="Replace Mods"
          cancelLabel="Cancel"
          isLoading={isPending}
          onConfirm={submitImport}
          onCancel={() => setIsConfirmingReplace(false)}
        />
      )}
    </>
  );
}

export function ImportModsModal({
  isOpen,
  serverId,
  installedMods,
  installedWorkshopIds,
  isServerLocked,
  onClose,
}: ImportModsModalProps) {
  if (!isOpen) return null;

  return (
    <ImportModsDialog
      serverId={serverId}
      installedMods={installedMods}
      installedWorkshopIds={installedWorkshopIds}
      isServerLocked={isServerLocked}
      onClose={onClose}
    />
  );
}
