import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import type { ModLoadTarget } from '@aegis/api-contracts';
import { Button, Input, Select } from '@aegis/ui';
import type { DiscardGuard } from '@aegis/web/core';

import { LOAD_TARGET_OPTIONS } from './add-mod.utils';
import { useLocalModForm } from './useLocalModForm';

export function LocalModTab({
  serverId,
  loadTarget,
  onLoadTargetChange,
  onClose,
  discardGuardSlot,
}: {
  serverId: string;
  loadTarget: ModLoadTarget;
  onLoadTargetChange: (target: ModLoadTarget) => void;
  onClose: () => void;
  discardGuardSlot: RefObject<DiscardGuard | null>;
}) {
  const { t } = useTranslation();
  const {
    name,
    setName,
    folderName,
    setFolderName,
    fieldErrors,
    registerForm,
    isPending,
    handleSubmit,
    confirmDiscard,
  } = useLocalModForm({ serverId, loadTarget, onClose, discardGuardSlot });

  return (
    <form ref={registerForm} noValidate onSubmit={handleSubmit} className="space-y-4">
      <Input
        label={t('mods.fields.name')}
        placeholder={t('mods.addMod.local.namePlaceholder')}
        value={name}
        error={fieldErrors.name}
        onChange={e => {
          setName(e.target.value);
        }}
      />

      <div className="space-y-1">
        <Input
          label={t('mods.fields.folder')}
          placeholder={t('mods.addMod.local.folderPlaceholder')}
          value={folderName}
          error={fieldErrors.folderName}
          onChange={e => {
            setFolderName(e.target.value);
          }}
        />
        <p className="text-xs text-[var(--color-text-muted)]">
          {t('mods.addMod.local.folderHint')}
        </p>
      </div>

      <Select
        label={t('mods.fields.loadTarget')}
        options={LOAD_TARGET_OPTIONS}
        value={loadTarget}
        onChange={val => {
          if (val) onLoadTargetChange(val);
        }}
      />

      <div className="flex justify-end gap-3 pt-4 border-t border-[var(--color-border)]">
        <Button variant="secondary" type="button" onClick={() => confirmDiscard(onClose)}>
          {t('common.actions.cancel')}
        </Button>
        <Button variant="primary" type="submit" isLoading={isPending}>
          {t('mods.addMod.local.submit')}
        </Button>
      </div>
    </form>
  );
}
