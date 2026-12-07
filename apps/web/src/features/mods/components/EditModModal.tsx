import { type RefObject, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useMutation } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import {
  MOD_LOAD_TARGET,
  type ModLoadTarget,
  type ServerModDto,
  type UpdateServerModDto,
} from '@aegis/api-contracts';
import { Button, Input, Modal, Select, type SelectOption } from '@aegis/ui';
import { SaveButton } from '@aegis/web/components';
import {
  type DiscardGuard,
  i18n,
  notifyApiError,
  notifySuccess,
  useDiscardGuardSlot,
  useEditableForm,
  usePublishDiscardGuard,
} from '@aegis/web/core';

import { useInvalidateMods } from '../mods.queries';

export interface EditModModalProps {
  isOpen: boolean;
  mod: ServerModDto | null;
  serverId: string;
  isServerLocked: boolean;
  onClose: () => void;
}

interface EditModValues extends Record<string, unknown> {
  name: string;
  folderName: string;
  loadTarget: ModLoadTarget;
}

function toEditModPayload(values: EditModValues): UpdateServerModDto {
  return {
    name: values.name.trim(),
    folderName: values.folderName.trim(),
    loadTarget: values.loadTarget,
  };
}

function validateEditModForm({ name, folderName }: EditModValues): Record<string, string> {
  const errors: Record<string, string> = {};
  const trimmedName = name.trim();
  const trimmedFolder = folderName.trim();

  if (!trimmedName) {
    errors.name = i18n.t('mods.validation.nameRequired');
  }

  if (!trimmedFolder) {
    errors.folderName = i18n.t('mods.validation.folderRequired');
  } else if (!trimmedFolder.startsWith('@') || trimmedFolder.length < 2) {
    errors.folderName = i18n.t('mods.validation.folderFormat');
  } else if (trimmedFolder.includes('..') || /[;/\\\0]/.test(trimmedFolder)) {
    errors.folderName = i18n.t('mods.validation.folderForbidden');
  }

  return errors;
}

function EditModForm({
  mod,
  serverId,
  isServerLocked,
  onClose,
  discardGuardSlot,
}: {
  mod: ServerModDto;
  serverId: string;
  isServerLocked: boolean;
  onClose: () => void;
  discardGuardSlot: RefObject<DiscardGuard | null>;
}) {
  const { t } = useTranslation();
  const invalidateMods = useInvalidateMods(serverId);
  const inFlightRef = useRef(false);

  const [name, setName] = useState(mod.name);
  const [folderName, setFolderName] = useState(mod.folderName);
  const [loadTarget, setLoadTarget] = useState<ModLoadTarget>(mod.loadTarget);

  const phase1TargetOptions: SelectOption<ModLoadTarget>[] = [
    { value: MOD_LOAD_TARGET.CLIENT_SERVER, label: t('mods.targets.clientServerFlag') },
    { value: MOD_LOAD_TARGET.SERVER_ONLY, label: t('mods.targets.serverOnlyFlag') },
  ];
  const targetOptions: SelectOption<ModLoadTarget>[] =
    mod.loadTarget === MOD_LOAD_TARGET.CLIENT_OPTIONAL
      ? [
          ...phase1TargetOptions,
          { value: MOD_LOAD_TARGET.CLIENT_OPTIONAL, label: t('mods.targets.clientOptionalLegacy') },
        ]
      : phase1TargetOptions;

  const updateMutation = useMutation({
    mutationFn: (dto: UpdateServerModDto) => apiClient.mods.update(serverId, mod.id, dto),
    onSuccess: updated => {
      invalidateMods();
      notifySuccess('MOD_UPDATED', { name: updated.name });
      onClose();
    },
    onError: (err: Error) => {
      if (!reportServerErrors(err)) notifyApiError(err, t('mods.edit.failed'));
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const {
    registerForm,
    hasChanges,
    errors: fieldErrors,
    handleSubmit,
    reportServerErrors,
    confirmDiscard,
  } = useEditableForm({
    values: { name, folderName, loadTarget },
    baseline: { name: mod.name, folderName: mod.folderName, loadTarget: mod.loadTarget },
    toPayload: toEditModPayload,
    validate: validateEditModForm,
    isPending: updateMutation.isPending,
  });

  usePublishDiscardGuard(discardGuardSlot, confirmDiscard);

  const submitValidForm = () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    updateMutation.mutate(toEditModPayload({ name, folderName, loadTarget }));
  };

  return (
    <form
      ref={registerForm}
      noValidate
      onSubmit={e => handleSubmit(e, submitValidForm)}
      className="space-y-4"
    >
      <Input
        label={t('mods.fields.name')}
        value={name}
        disabled={isServerLocked}
        error={fieldErrors.name}
        onChange={e => {
          setName(e.target.value);
        }}
      />

      <div className="space-y-1">
        <Input
          label={t('mods.fields.folder')}
          placeholder="@CF"
          value={folderName}
          disabled={isServerLocked}
          error={fieldErrors.folderName}
          onChange={e => {
            setFolderName(e.target.value);
          }}
        />
        <p className="text-xs text-[var(--color-text-muted)]">{t('mods.edit.folderHint')}</p>
      </div>

      <Select
        label={t('mods.fields.loadTarget')}
        options={targetOptions}
        value={loadTarget}
        disabled={isServerLocked}
        onChange={val => {
          if (val) {
            setLoadTarget(val);
          }
        }}
      />

      <div className="flex justify-end gap-3 pt-4 border-t border-[var(--color-border)]">
        <Button variant="secondary" type="button" onClick={() => confirmDiscard(onClose)}>
          {t('common.actions.cancel')}
        </Button>
        <SaveButton
          type="submit"
          hasChanges={hasChanges && !isServerLocked}
          isPending={updateMutation.isPending}
        >
          {t('mods.edit.save')}
        </SaveButton>
      </div>
    </form>
  );
}

function EditModDialog({
  mod,
  serverId,
  isServerLocked,
  onClose,
}: {
  mod: ServerModDto;
  serverId: string;
  isServerLocked: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { slotRef, runGuarded } = useDiscardGuardSlot();
  const requestClose = () => runGuarded(onClose);

  return (
    <Modal
      title={t('mods.edit.title')}
      description={
        <Trans
          t={t}
          i18nKey="mods.edit.description"
          components={{ code: <code className="font-mono" /> }}
        />
      }
      icon={
        <div className="p-2 rounded-lg bg-[var(--color-primary-light)] text-[var(--color-primary)]">
          <Pencil className="w-5 h-5" />
        </div>
      }
      onClose={requestClose}
    >
      <EditModForm
        key={mod.id}
        mod={mod}
        serverId={serverId}
        isServerLocked={isServerLocked}
        onClose={onClose}
        discardGuardSlot={slotRef}
      />
    </Modal>
  );
}

export function EditModModal({
  isOpen,
  mod,
  serverId,
  isServerLocked,
  onClose,
}: EditModModalProps) {
  if (!isOpen || !mod) return null;

  return (
    <EditModDialog
      mod={mod}
      serverId={serverId}
      isServerLocked={isServerLocked}
      onClose={onClose}
    />
  );
}
