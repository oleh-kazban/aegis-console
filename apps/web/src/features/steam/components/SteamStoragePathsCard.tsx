import type { SteamSettingsDto } from '@aegis/api-contracts';
import { Card, Input, ProgressBar } from '@aegis/ui';

import type { SteamSettingsFormState } from '../hooks/useSteamSettingsForm';
import { resolveStorageVariant } from '../steam-settings.utils';

function WorkshopCapacityBar({ storage }: { storage?: { totalBytes: number; freeBytes: number } }) {
  if (!storage || storage.totalBytes <= 0) {
    return (
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
        Volume capacity unknown until path is created and verified
      </p>
    );
  }

  const freeGb = storage.freeBytes / 1024 ** 3;
  const totalGb = storage.totalBytes / 1024 ** 3;
  const usedPercent = Math.min(
    100,
    Math.max(0, ((storage.totalBytes - storage.freeBytes) / storage.totalBytes) * 100),
  );
  const variant = resolveStorageVariant(storage.freeBytes);

  return (
    <div className="mt-2">
      <ProgressBar
        value={usedPercent}
        variant={variant}
        size="sm"
        showValue
        valueLabel={`${freeGb.toFixed(1)} GB free of ${totalGb.toFixed(1)} GB`}
        aria-label="Workshop storage partition capacity"
      />
    </div>
  );
}

interface SteamStoragePathsCardProps {
  settings: SteamSettingsDto;
  form: SteamSettingsFormState;
}

export function SteamStoragePathsCard({ settings, form }: SteamStoragePathsCardProps) {
  const { values, fieldErrors, setField } = form;

  return (
    <Card
      title="Filesystem & Workshop Storage Paths"
      subtitle="Local filesystem directories for the SteamCMD binary, workshop downloads, and session metadata"
    >
      <div className="space-y-4 pt-2">
        <div className="space-y-1">
          <Input
            label="SteamCMD Binary Path"
            placeholder="e.g. C:\steamcmd\steamcmd.exe or /usr/games/steamcmd"
            value={values.steamCmdPath}
            error={fieldErrors.steamCmdPath}
            onChange={e => {
              setField('steamCmdPath', e.target.value);
            }}
          />
          <p className="text-xs text-[var(--color-text-muted)]">
            Absolute path to the executable binary or its parent directory.
          </p>
        </div>

        <div className="space-y-1">
          <Input
            label="Workshop Staging Path"
            placeholder="e.g. D:\DayZServer\steamapps\workshop"
            value={values.steamWorkshopPath}
            error={fieldErrors.steamWorkshopPath}
            onChange={e => {
              setField('steamWorkshopPath', e.target.value);
            }}
          />
          <p className="text-xs text-[var(--color-text-muted)]">
            Directory where DayZ mods are downloaded. Needs capacity for 50GB–200GB+.
          </p>
          <WorkshopCapacityBar storage={settings.storageStats?.workshop} />
        </div>

        <div className="space-y-1">
          <Input
            label="SteamCMD Working Folder"
            placeholder="e.g. C:\DayZServer\steamapps"
            value={values.steamMetaPath}
            error={fieldErrors.steamMetaPath}
            onChange={e => {
              setField('steamMetaPath', e.target.value);
            }}
          />
          <p className="text-xs text-[var(--color-text-muted)]">
            Folder where SteamCMD runs are started. Session files are kept by SteamCMD next to its
            program, not here.
          </p>
        </div>
      </div>
    </Card>
  );
}
