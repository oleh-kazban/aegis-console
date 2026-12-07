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
}: {
  loadTarget: ModLoadTarget;
  onLoadTargetChange: (target: ModLoadTarget) => void;
  markAsInstalled: boolean;
  onMarkAsInstalledChange: (checked: boolean) => void;
  markAsInstalledDescription: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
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
          onChange={e => onMarkAsInstalledChange(e.target.checked)}
        />
      </div>
    </div>
  );
}
