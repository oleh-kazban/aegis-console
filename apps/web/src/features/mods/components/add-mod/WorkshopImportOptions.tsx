import { useTranslation } from 'react-i18next';

import type { ModLoadTarget } from '@aegis/api-contracts';
import { Select, Toggle } from '@aegis/ui';

import { LOAD_TARGET_OPTIONS } from './add-mod.utils';

export function WorkshopImportOptions({
  loadTarget,
  onLoadTargetChange,
  markAsInstalled,
  onMarkAsInstalledChange,
  markAsInstalledDescription,
  installAfterAdd,
  onInstallAfterAddChange,
  installAfterAddDisabled,
  installAfterAddHint,
}: {
  loadTarget: ModLoadTarget;
  onLoadTargetChange: (target: ModLoadTarget) => void;
  markAsInstalled: boolean;
  onMarkAsInstalledChange: (checked: boolean) => void;
  markAsInstalledDescription: string;
  installAfterAdd?: boolean;
  onInstallAfterAddChange?: (checked: boolean) => void;
  installAfterAddDisabled?: boolean;
  installAfterAddHint?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3 pt-1">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Select
          label={t('mods.fields.loadTarget')}
          options={LOAD_TARGET_OPTIONS}
          value={loadTarget}
          onChange={val => {
            if (val) onLoadTargetChange(val);
          }}
        />
        <div className="flex items-end pb-1">
          <Toggle
            label={t('mods.addMod.markInstalled')}
            description={markAsInstalledDescription}
            checked={markAsInstalled}
            disabled={Boolean(installAfterAdd)}
            onChange={e => onMarkAsInstalledChange(e.target.checked)}
          />
        </div>
      </div>

      {onInstallAfterAddChange && (
        <Toggle
          label={t('mods.sync.installAfterAdd')}
          description={installAfterAddHint ?? t('mods.sync.installAfterAddHint')}
          checked={Boolean(installAfterAdd)}
          disabled={Boolean(installAfterAddDisabled)}
          onChange={e => onInstallAfterAddChange(e.target.checked)}
        />
      )}
    </div>
  );
}
