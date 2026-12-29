import { useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Server } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import {
  type CreateServerDto,
  DEFAULT_GAME_PORT,
  DEFAULT_RCON_PORT,
  portSchema,
  rconPasswordSchema,
  serverNameSchema,
  type ServerSummaryDto,
  type ServerWarningDto,
} from '@aegis/api-contracts';
import { Button, Input, Modal, PasswordInput, Toggle } from '@aegis/ui';
import {
  i18n,
  type NotificationCode,
  notifyApiError,
  notifySuccess,
  notifyWarning,
  serverQueryKeys,
  useActiveServer,
  useEditableForm,
  useInvalidateServerList,
} from '@aegis/web/core';

import { PasswordStrengthBar } from '../../components/forms/PasswordStrengthBar';

import { portRangeMessage, translateServerIssue } from './server-validation-messages';

type ServerWarningCode = ServerWarningDto['code'];

const WARNING_NOTIFICATION = {
  INSTALL_PATH_MISSING: 'SERVER_INSTALL_PATH_MISSING',
  SERVER_EXECUTABLE_MISSING: 'SERVER_EXECUTABLE_MISSING',
} as const satisfies Record<ServerWarningCode, NotificationCode>;

export interface CreateServerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface CreateServerValidationInput {
  name: string;
  installPath: string;
  gamePort: number;
  rconPort: number;
  queryPort: string;
  rconPassword: string;
}

function validateCreateServerPaths(
  input: CreateServerValidationInput,
  errors: Record<string, string>,
): void {
  if (!input.installPath.trim()) {
    errors.installPath = i18n.t('serverSettings.validation.installPathRequired');
  }
}

function validateCreateServerPorts(
  input: CreateServerValidationInput,
  errors: Record<string, string>,
): void {
  if (!portSchema.safeParse(input.gamePort).success) {
    errors.gamePort = portRangeMessage();
  }
  if (!portSchema.safeParse(input.rconPort).success) {
    errors.rconPort = portRangeMessage();
  }
  if (input.gamePort === input.rconPort) {
    errors.gamePort = i18n.t('serverSettings.validation.gameRconPortsDistinct');
  }
  if (input.queryPort) {
    const queryPort = Number(input.queryPort);
    if (!portSchema.safeParse(queryPort).success) {
      errors.queryPort = portRangeMessage();
    } else if (queryPort === input.gamePort || queryPort === input.rconPort) {
      errors.queryPort = i18n.t('serverSettings.validation.queryPortDistinct');
    }
  }
}

function validateCreateServerForm(input: CreateServerValidationInput): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.name.trim()) {
    errors.name = i18n.t('serverSettings.validation.nameRequired');
  } else {
    const nameResult = serverNameSchema.safeParse(input.name.trim());
    if (!nameResult.success) {
      errors.name = translateServerIssue(nameResult.error.issues[0], 'name');
    }
  }

  validateCreateServerPaths(input, errors);
  validateCreateServerPorts(input, errors);

  if (input.rconPassword) {
    const rconResult = rconPasswordSchema.safeParse(input.rconPassword);
    if (!rconResult.success) {
      errors.rconPassword = translateServerIssue(rconResult.error.issues[0], 'rconPassword');
    }
  }

  return errors;
}

function CreateServerDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const invalidateServerList = useInvalidateServerList();
  const { setActiveServerId } = useActiveServer();
  const inFlightRef = useRef(false);
  const queryPortHintId = useId();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [gamePort, setGamePort] = useState(DEFAULT_GAME_PORT);
  const [rconPort, setRconPort] = useState(DEFAULT_RCON_PORT);
  // null until the operator types: the field then shows the port read from serverDZ.cfg.
  const [typedQueryPort, setTypedQueryPort] = useState<string | null>(null);
  const [rconPassword, setRconPassword] = useState('');
  const [installPath, setInstallPath] = useState('C:\\DayZServer');
  const [isDefault, setIsDefault] = useState(false);
  // Committed on blur, so typing a path does not read the disk on every keystroke.
  const [lookupPath, setLookupPath] = useState(installPath);
  const queryPort = typedQueryPort ?? '';

  const diskQueryPort = useQuery({
    queryKey: ['servers', 'disk-query-port', lookupPath],
    queryFn: () => apiClient.servers.readDiskQueryPort({ installPath: lookupPath }),
    enabled: lookupPath !== '',
    retry: false,
    gcTime: 0,
    meta: { suppressErrorToast: true },
  });
  // Only shown, never submitted: the server reads the file itself and names it in a collision.
  const diskPort = installPath.trim() === lookupPath ? diskQueryPort.data?.queryPort : null;

  const createMutation = useMutation({
    mutationFn: (dto: CreateServerDto) => apiClient.servers.create(dto),
    onSuccess: newServer => {
      queryClient.setQueryData(serverQueryKeys.detail(newServer.id), newServer);
      // Seed the list before switching: otherwise useActiveServer's URL sync sees an unknown
      // serverId and redirects back to the default server until the refetch lands.
      queryClient.setQueryData<ServerSummaryDto[]>(serverQueryKeys.list(), old =>
        old ? [...old.filter(s => s.id !== newServer.id), newServer] : [newServer],
      );
      invalidateServerList();
      releaseUnsavedChanges();
      setActiveServerId(newServer.id);
      notifySuccess('SERVER_CREATED', { name: newServer.name });
      const [warning] = newServer.warnings;
      if (warning) {
        notifyWarning(WARNING_NOTIFICATION[warning.code], { path: newServer.installPath });
      }
      onClose();
    },
    onError: (err: Error) => {
      if (!reportServerErrors(err)) notifyApiError(err, t('serverSettings.create.errorTitle'));
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const {
    registerForm,
    errors: fieldErrors,
    handleSubmit,
    reportServerErrors,
    clearServerErrors,
    confirmDiscard,
    releaseUnsavedChanges,
  } = useEditableForm({
    values: {
      name,
      description,
      installPath,
      gamePort,
      rconPort,
      queryPort,
      rconPassword,
      isDefault,
    },
    baseline: null,
    validate: validateCreateServerForm,
    isPending: createMutation.isPending,
  });

  const requestClose = () => confirmDiscard(onClose);

  const submitValidForm = () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;

    createMutation.mutate({
      name: name.trim(),
      description: description.trim() || undefined,
      installPath: installPath.trim(),
      gamePort: Number(gamePort),
      rconPort: Number(rconPort),
      queryPort: queryPort ? Number(queryPort) : undefined,
      rconPassword: rconPassword || undefined,
      isDefault,
    });
  };

  return (
    <Modal
      size="lg"
      title={t('serverSettings.create.title')}
      description={t('serverSettings.create.description')}
      icon={
        <div className="p-2 rounded-lg bg-[var(--color-primary-light)] text-[var(--color-primary)]">
          <Server className="w-5 h-5" />
        </div>
      }
      isBusy={createMutation.isPending}
      onClose={requestClose}
    >
      <form
        ref={registerForm}
        noValidate
        onSubmit={e => handleSubmit(e, submitValidForm)}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label={t('serverSettings.general.nameLabel')}
            placeholder={t('serverSettings.create.namePlaceholder')}
            value={name}
            error={fieldErrors.name}
            onChange={e => {
              setName(e.target.value);
            }}
          />
          <Input
            label={t('serverSettings.general.descriptionLabel')}
            placeholder={t('serverSettings.create.descriptionPlaceholder')}
            value={description}
            error={fieldErrors.description}
            onChange={e => {
              setDescription(e.target.value);
            }}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label={t('serverSettings.create.gamePort')}
            type="number"
            value={gamePort}
            error={fieldErrors.gamePort}
            onChange={e => {
              setGamePort(Number(e.target.value));
            }}
          />
          <Input
            label={t('serverSettings.create.rconPort')}
            type="number"
            value={rconPort}
            error={fieldErrors.rconPort}
            onChange={e => {
              setRconPort(Number(e.target.value));
            }}
          />
        </div>

        <div>
          <Input
            label={t('serverSettings.create.queryPort')}
            type="number"
            value={typedQueryPort ?? diskPort ?? ''}
            error={fieldErrors.queryPort}
            aria-describedby={queryPortHintId}
            onChange={e => {
              setTypedQueryPort(e.target.value);
            }}
          />
          <p id={queryPortHintId} className="mt-1 text-xs text-[var(--color-text-muted)]">
            {t('serverSettings.create.queryPortHint')}
          </p>
        </div>

        <div>
          <PasswordInput
            label={t('serverSettings.create.rconPassword')}
            placeholder={t('serverSettings.network.passwordPlaceholder')}
            value={rconPassword}
            error={fieldErrors.rconPassword}
            onChange={e => {
              setRconPassword(e.target.value);
            }}
          />
          <PasswordStrengthBar password={rconPassword} />
        </div>

        <div className="space-y-3 pt-2 border-t border-[var(--color-border)]">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">
            {t('serverSettings.create.storageHeading')}
          </h3>
          <Input
            label={t('serverSettings.storage.installPath')}
            placeholder={t('serverSettings.storage.installPathPlaceholder')}
            value={installPath}
            error={fieldErrors.installPath}
            onChange={e => {
              setInstallPath(e.target.value);
              // A new folder refills an emptied field and outdates its error.
              setTypedQueryPort(typed => typed || null);
              clearServerErrors(['queryPort']);
            }}
            onBlur={() => setLookupPath(installPath.trim())}
          />
        </div>

        <p className="text-xs text-[var(--color-text-muted)]">
          <Trans
            i18nKey="serverSettings.create.launchHint"
            components={{ code: <code className="font-mono" /> }}
          />
        </p>

        <div className="pt-2">
          <Toggle
            checked={isDefault}
            onChange={e => setIsDefault(e.target.checked)}
            label={t('serverSettings.create.defaultLabel')}
            description={t('serverSettings.create.defaultDescription')}
          />
        </div>

        <div className="flex justify-end gap-3 pt-4 border-t border-[var(--color-border)]">
          <Button variant="secondary" type="button" onClick={requestClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button variant="primary" type="submit" isLoading={createMutation.isPending}>
            {t('serverSettings.create.submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function CreateServerModal({ isOpen, onClose }: CreateServerModalProps) {
  if (!isOpen) return null;
  return <CreateServerDialog onClose={onClose} />;
}
