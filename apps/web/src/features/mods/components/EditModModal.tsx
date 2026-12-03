import { type RefObject, useRef, useState } from 'react';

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

const PHASE_1_LOAD_TARGET_OPTIONS: SelectOption<ModLoadTarget>[] = [
  { value: MOD_LOAD_TARGET.CLIENT_SERVER, label: 'Client & Server (-mod=)' },
  { value: MOD_LOAD_TARGET.SERVER_ONLY, label: 'Server Only (-serverMod=)' },
];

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
    errors.name = 'Mod name is required.';
  }

  if (!trimmedFolder) {
    errors.folderName = 'Mod folder name is required.';
  } else if (!trimmedFolder.startsWith('@') || trimmedFolder.length < 2) {
    errors.folderName = 'Mod folder name must start with @ and include at least one character.';
  } else if (trimmedFolder.includes('..') || /[;/\\\0]/.test(trimmedFolder)) {
    errors.folderName = 'Mod folder name contains forbidden characters.';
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
  const invalidateMods = useInvalidateMods(serverId);
  const inFlightRef = useRef(false);

  const [name, setName] = useState(mod.name);
  const [folderName, setFolderName] = useState(mod.folderName);
  const [loadTarget, setLoadTarget] = useState<ModLoadTarget>(mod.loadTarget);

  const targetOptions: SelectOption<ModLoadTarget>[] =
    mod.loadTarget === MOD_LOAD_TARGET.CLIENT_OPTIONAL
      ? [
          ...PHASE_1_LOAD_TARGET_OPTIONS,
          { value: MOD_LOAD_TARGET.CLIENT_OPTIONAL, label: 'Client Optional (Legacy)' },
        ]
      : PHASE_1_LOAD_TARGET_OPTIONS;

  const updateMutation = useMutation({
    mutationFn: (dto: UpdateServerModDto) => apiClient.mods.update(serverId, mod.id, dto),
    onSuccess: updated => {
      invalidateMods();
      notifySuccess('MOD_UPDATED', { name: updated.name });
      onClose();
    },
    onError: (err: Error) => {
      reportServerErrors(err);
      notifyApiError(err, 'Failed to Update Mod');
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
        label="Mod Name"
        value={name}
        disabled={isServerLocked}
        error={fieldErrors.name}
        onChange={e => {
          setName(e.target.value);
        }}
      />

      <div className="space-y-1">
        <Input
          label="@Folder Name"
          placeholder="@CF"
          value={folderName}
          disabled={isServerLocked}
          error={fieldErrors.folderName}
          onChange={e => {
            setFolderName(e.target.value);
          }}
        />
        <p className="text-xs text-[var(--color-text-muted)]">
          Must begin with @ and match the mod directory name on disk.
        </p>
      </div>

      <Select
        label="Load Target"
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
          Cancel
        </Button>
        <SaveButton
          type="submit"
          hasChanges={hasChanges && !isServerLocked}
          isPending={updateMutation.isPending}
        >
          Save Changes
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
  const { slotRef, runGuarded } = useDiscardGuardSlot();
  const requestClose = () => runGuarded(onClose);

  return (
    <Modal
      title="Edit Mod Configuration"
      description={
        <>
          Update display name, <code className="font-mono">@folderName</code>, and launch target
        </>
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
