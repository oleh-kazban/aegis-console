import { type SyntheticEvent, useEffect, useRef, useState } from 'react';

import { useMutation } from '@tanstack/react-query';

import { apiClient } from '@aegis/api-client';
import {
  isServerActiveStatus,
  type ServerDetailDto,
  type UpdateServerDto,
  type ValidateServerPathsRequestDto,
  type ValidateServerPathsResponseDto,
} from '@aegis/api-contracts';
import { i18n, notifyApiError, useEditableForm } from '@aegis/web/core';

import {
  toLaunchOptionsFormState,
  validateLaunchOptions,
} from '../components/launch-options/launch-options.utils';
import {
  buildUpdateServerPayload,
  normalizeServerSettings,
  type ServerSettingsValues,
  toServerSettingsValues,
  validateServerSettingsForm,
} from '../server-settings.utils';

export interface ServerSaveCallbacks {
  onSaved: (saved: ServerDetailDto) => void;
  /** Shows the error inline; true when the form did (and is still mounted). */
  onError: (err: unknown) => boolean;
}

interface UseServerSettingsFormOptions {
  detail: ServerDetailDto;
  onSave: (payload: UpdateServerDto, callbacks: ServerSaveCallbacks) => void;
  isSaving: boolean;
  onHasChangesChange: (hasChanges: boolean) => void;
}

export type ServerSettingsField =
  | 'name'
  | 'description'
  | 'gamePort'
  | 'rconPort'
  | 'rconIp'
  | 'publicAddress'
  | 'playerMessageLanguage'
  | 'rconPassword'
  | 'installPath'
  | 'missionPath'
  | 'launchOptions'
  | 'isDefault';

export type SetServerSettingsField = <K extends ServerSettingsField>(
  field: K,
  value: ServerSettingsValues[K],
) => void;

export function useServerSettingsForm({
  detail,
  onSave,
  isSaving,
  onHasChangesChange,
}: UseServerSettingsFormOptions) {
  const [name, setName] = useState(detail.name);
  const [description, setDescription] = useState(detail.description ?? '');
  const [gamePort, setGamePort] = useState(detail.gamePort);
  const [rconPort, setRconPort] = useState(detail.rconPort);
  const [rconIp, setRconIp] = useState(detail.rconIp);
  const [publicAddress, setPublicAddress] = useState(detail.publicAddress ?? '');
  const [playerMessageLanguage, setPlayerMessageLanguage] = useState(detail.playerMessageLanguage);
  const [rconPassword, setRconPassword] = useState(detail.rconPassword ?? '');
  const [installPath, setInstallPath] = useState(detail.installPath);
  const [missionPath, setMissionPath] = useState(detail.missionPath);
  const [launchOptions, setLaunchOptions] = useState(() =>
    toLaunchOptionsFormState(detail.launchOptions),
  );
  const [isDefault, setIsDefault] = useState(detail.isDefault);
  const [validationResult, setValidationResult] = useState<ValidateServerPathsResponseDto | null>(
    null,
  );
  const validateInFlightRef = useRef(false);
  const formMountedRef = useRef(true);
  useEffect(() => {
    formMountedRef.current = true;
    return () => {
      formMountedRef.current = false;
    };
  }, []);
  const mountedServerIdRef = useRef(detail.id);
  const prevDetailRconRef = useRef(detail.rconPassword ?? '');
  const prevDetailMissionRef = useRef(detail.missionPath);

  const isServerLocked = isServerActiveStatus(detail.status);
  const values: ServerSettingsValues = {
    name,
    description,
    gamePort,
    rconPort,
    rconIp,
    publicAddress,
    playerMessageLanguage,
    rconPassword,
    installPath,
    missionPath,
    launchOptions,
    isDefault,
  };
  const {
    registerForm,
    hasChanges,
    errors,
    handleSubmit,
    reportServerErrors,
    clearServerErrors,
    markSaved,
  } = useEditableForm({
    values,
    baseline: toServerSettingsValues(detail),
    toPayload: normalizeServerSettings,
    validate: v => ({
      ...validateServerSettingsForm({ ...v, isServerLocked, queryPort: detail.queryPort }),
      ...(isServerLocked ? {} : validateLaunchOptions(v.launchOptions)),
    }),
    isPending: isSaving,
  });

  useEffect(() => {
    onHasChangesChange(hasChanges);
  }, [hasChanges, onHasChangesChange]);

  useEffect(() => {
    const incoming = detail.rconPassword ?? '';
    if (incoming !== prevDetailRconRef.current) {
      setRconPassword(incoming);
      prevDetailRconRef.current = incoming;
    }
  }, [detail.rconPassword]);

  useEffect(() => {
    if (detail.missionPath !== prevDetailMissionRef.current) {
      setMissionPath(detail.missionPath);
      prevDetailMissionRef.current = detail.missionPath;
    }
  }, [detail.missionPath]);

  useEffect(() => {
    mountedServerIdRef.current = detail.id;
    return () => {
      mountedServerIdRef.current = '';
    };
  }, [detail.id]);
  interface ValidatePathsMutationVars {
    serverId: string;
    dto: ValidateServerPathsRequestDto;
    sentValues: ServerSettingsValues;
  }

  const validatePathsMutation = useMutation({
    mutationFn: ({ serverId, dto }: ValidatePathsMutationVars) =>
      apiClient.servers.validatePaths(serverId, dto),
    onSuccess: (result, variables) => {
      if (mountedServerIdRef.current !== variables.serverId) {
        return;
      }
      setValidationResult(result);
      clearServerErrors(['installPath', 'missionPath']);
    },
    onError: (err: Error, variables) => {
      if (mountedServerIdRef.current !== variables.serverId) {
        return;
      }
      setValidationResult(null);
      if (!reportServerErrors(err, variables.sentValues)) {
        notifyApiError(err, i18n.t('serverSettings.storage.validateErrorTitle'));
      }
    },
    onSettled: () => {
      validateInFlightRef.current = false;
    },
  });

  // Path validation is user-initiated only (Validate Paths button); nothing runs on mount.
  const handleValidatePaths = () => {
    if (validatePathsMutation.isPending || validateInFlightRef.current) {
      return;
    }
    validateInFlightRef.current = true;
    const trimmedMission = missionPath.trim();
    validatePathsMutation.mutate({
      serverId: detail.id,
      sentValues: values,
      dto: {
        installPath: installPath.trim(),
        profilePath: 'profiles',
        ...(trimmedMission ? { missionPath: trimmedMission } : {}),
      },
    });
  };
  const setters = {
    name: setName,
    description: setDescription,
    gamePort: setGamePort,
    rconPort: setRconPort,
    rconIp: setRconIp,
    publicAddress: setPublicAddress,
    playerMessageLanguage: setPlayerMessageLanguage,
    rconPassword: setRconPassword,
    installPath: setInstallPath,
    missionPath: setMissionPath,
    launchOptions: setLaunchOptions,
    isDefault: setIsDefault,
  };
  const setField: SetServerSettingsField = (field, value) => {
    (setters[field] as (next: typeof value) => void)(value);
  };

  const submitValidForm = () => {
    const payload = buildUpdateServerPayload(values, detail, isServerLocked);

    onSave(payload, {
      onSaved: saved => {
        markSaved();
        const nextRcon = saved.rconPassword ?? '';
        prevDetailRconRef.current = nextRcon;
        setRconPassword(nextRcon);
        prevDetailMissionRef.current = saved.missionPath;
        setMissionPath(saved.missionPath);
        setLaunchOptions(toLaunchOptionsFormState(saved.launchOptions));
      },
      // Wrap: mutate passes the request payload as a 2nd argument, which is not the form values.
      // The update mutation's onError decides the toast from this result.
      onError: err => formMountedRef.current && reportServerErrors(err),
    });
  };

  return {
    values,
    errors,
    hasChanges,
    isServerLocked,
    validationResult,
    isValidating: validatePathsMutation.isPending,
    registerForm,
    setField,
    handleValidatePaths,
    handleSubmit: (e: SyntheticEvent) => handleSubmit(e, submitValidForm),
  };
}
