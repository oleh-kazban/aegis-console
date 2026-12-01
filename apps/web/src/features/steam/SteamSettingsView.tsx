import { useRef, useState } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Fingerprint, KeyRound, Save, Terminal, Trash2 } from 'lucide-react';

import { apiClient } from '@aegis/api-client';
import {
  STEAM_STORAGE_DANGER_FREE_BYTES,
  STEAM_STORAGE_WARNING_FREE_BYTES,
  type SteamDiagnosticsResultDto,
  type SteamSettingsDto,
  type UpdateSteamSettingsDto,
} from '@aegis/api-contracts';
import {
  Button,
  Card,
  Input,
  PasswordInput,
  ProgressBar,
  type ProgressBarVariant,
  Select,
  type SelectOption,
  StatusTag,
  Tag,
  Toggle,
} from '@aegis/ui';
import { PageContainer, SaveButton } from '@aegis/web/components';

import { notifyApiError, notifyInfo, notifySuccess, useEditableForm } from '../../core';

import { SteamDiagnosticsModal } from './components/SteamDiagnosticsModal';
import { SteamGuardChallengeModal } from './components/SteamGuardChallengeModal';
import { useInvalidateSteamSettings } from './hooks/useInvalidateSteamSettings';
import { resolveAuthFailureMessage, useSteamAuthChallenge } from './hooks/useSteamAuthChallenge';

const AUTH_MODE_OPTIONS: SelectOption[] = [
  { value: 'anonymous', label: 'Anonymous (Public installations)' },
  { value: 'account', label: 'Dedicated Steam Account (Workshop & private branches)' },
];

const APP_ID_OPTIONS: SelectOption[] = [
  { value: '223350', label: '223350 (DayZ Server - Stable)' },
  { value: '1042420', label: '1042420 (DayZ Experimental Server)' },
];

function getSessionBadge(status: string) {
  switch (status) {
    case 'AUTHENTICATED':
      return <StatusTag status="online" label="Authenticated (Token Cached)" />;
    case 'CHALLENGE_REQUIRED':
      return <StatusTag status="warning" label="Steam Guard 2FA Pending" />;
    case 'EXPIRED':
      return <StatusTag status="danger" label="Session Expired" />;
    case 'UNAUTHENTICATED':
    default:
      return <StatusTag status="offline" label="Unauthenticated" />;
  }
}

function resolveAccountErrors(
  authMode: 'anonymous' | 'account',
  username: string,
  password: string,
  hasPassword: boolean,
): Record<string, string> {
  if (authMode !== 'account') return {};
  const errors: Record<string, string> = {};
  if (!username.trim()) {
    errors.steamUsername = 'Steam username is required for dedicated account mode';
  }
  if (!hasPassword && !password.trim()) {
    errors.steamPassword = 'Password is required when configuring a dedicated Steam account';
  }
  return errors;
}

function resolveBranchPassword(
  useCustomBranch: boolean,
  hasBranchPassword: boolean,
  isChangingBranchPassword: boolean,
  branchPassword: string,
): string | null | undefined {
  if (!useCustomBranch) {
    return hasBranchPassword ? null : undefined;
  }
  if (!hasBranchPassword || isChangingBranchPassword) {
    if (branchPassword.trim()) {
      return branchPassword.trim();
    }
    if (isChangingBranchPassword && hasBranchPassword) {
      return null;
    }
  }
  return undefined;
}

function resolveSteamPassword(
  authMode: 'anonymous' | 'account',
  hasPassword: boolean,
  isChangingPassword: boolean,
  steamPassword: string,
): string | undefined {
  if (authMode !== 'account') return undefined;
  if ((isChangingPassword || !hasPassword) && steamPassword.trim()) {
    return steamPassword.trim();
  }
  return undefined;
}

function resolveSteamWebApiKeyPayload(
  clearApiKeyOnSave: boolean,
  steamWebApiKey: string,
): string | null | undefined {
  if (clearApiKeyOnSave) {
    return null;
  }
  const trimmed = steamWebApiKey.trim();
  return trimmed ? trimmed : undefined;
}

interface SteamFormValues extends Record<string, unknown> {
  authMode: 'anonymous' | 'account';
  steamUsername: string;
  steamPassword: string;
  isChangingPassword: boolean;
  steamCmdPath: string;
  steamWorkshopPath: string;
  steamMetaPath: string;
  gameServerAppId: number;
  workshopAppId: number;
  useCustomBranch: boolean;
  branch: string;
  branchPassword: string;
  isChangingBranchPassword: boolean;
  steamWebApiKey: string;
  clearApiKeyOnSave: boolean;
}

function toSteamFormValues(settings: SteamSettingsDto): SteamFormValues {
  return {
    authMode: settings.authMode,
    steamUsername: settings.steamUsername || '',
    steamPassword: '',
    isChangingPassword: false,
    steamCmdPath: settings.steamCmdPath,
    steamWorkshopPath: settings.steamWorkshopPath,
    steamMetaPath: settings.steamMetaPath,
    gameServerAppId: settings.gameServerAppId,
    workshopAppId: settings.workshopAppId,
    useCustomBranch: settings.branch !== 'public' || settings.hasBranchPassword,
    branch: settings.branch,
    branchPassword: '',
    isChangingBranchPassword: false,
    steamWebApiKey: '',
    clearApiKeyOnSave: false,
  };
}

/** The update DTO a save would send; also the basis for change detection. */
function buildSteamSettingsDto(
  values: SteamFormValues,
  settings: SteamSettingsDto,
): UpdateSteamSettingsDto {
  const steamPassword = resolveSteamPassword(
    values.authMode,
    settings.hasPassword,
    values.isChangingPassword,
    values.steamPassword,
  );
  const branchPassword = resolveBranchPassword(
    values.useCustomBranch,
    settings.hasBranchPassword,
    values.isChangingBranchPassword,
    values.branchPassword,
  );
  const steamWebApiKey = resolveSteamWebApiKeyPayload(
    values.clearApiKeyOnSave,
    values.steamWebApiKey,
  );
  return {
    authMode: values.authMode,
    steamCmdPath: values.steamCmdPath.trim(),
    steamWorkshopPath: values.steamWorkshopPath.trim(),
    steamMetaPath: values.steamMetaPath.trim(),
    gameServerAppId: values.gameServerAppId,
    workshopAppId: values.workshopAppId,
    branch: values.useCustomBranch ? values.branch.trim() || 'public' : 'public',
    steamUsername: values.authMode === 'account' ? values.steamUsername.trim() : null,
    ...(steamPassword !== undefined && { steamPassword }),
    ...(branchPassword !== undefined && { branchPassword }),
    ...(steamWebApiKey !== undefined && { steamWebApiKey }),
  };
}

interface SteamWebApiKeyVaultSectionProps {
  hasSteamWebApiKey: boolean;
  isUpdatingApiKey: boolean;
  clearApiKeyOnSave: boolean;
  steamWebApiKey: string;
  error?: string;
  onStartUpdate: () => void;
  onCancelUpdate: () => void;
  onMarkClear: () => void;
  onUndoClear: () => void;
  onChangeKey: (val: string) => void;
}

function SteamWebApiKeyVaultSection({
  hasSteamWebApiKey,
  isUpdatingApiKey,
  clearApiKeyOnSave,
  steamWebApiKey,
  error,
  onStartUpdate,
  onCancelUpdate,
  onMarkClear,
  onUndoClear,
  onChangeKey,
}: SteamWebApiKeyVaultSectionProps) {
  let bodyContent: React.ReactNode;

  if (hasSteamWebApiKey && !isUpdatingApiKey && !clearApiKeyOnSave) {
    bodyContent = (
      <div className="flex items-center justify-between pt-1">
        <span className="text-xs text-[var(--color-text-muted)] font-mono">••••••••••••••••</span>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onStartUpdate}>
            Change Key
          </Button>
          <Button variant="ghost" destructive onClick={onMarkClear}>
            Clear Key
          </Button>
        </div>
      </div>
    );
  } else if (clearApiKeyOnSave) {
    bodyContent = (
      <div className="flex items-center justify-between pt-1">
        <span className="text-xs text-[var(--color-status-warning)]">
          Stored Steam Web API key will be removed when you save changes.
        </span>
        <Button variant="ghost" onClick={onUndoClear}>
          Keep Existing Key
        </Button>
      </div>
    );
  } else {
    bodyContent = (
      <div className="space-y-2">
        <PasswordInput
          label="Steam Web API Key"
          placeholder="Paste Steam Web API key"
          value={steamWebApiKey}
          error={error}
          onChange={e => onChangeKey(e.target.value)}
        />
        {hasSteamWebApiKey && (
          <div className="flex justify-end">
            <Button variant="ghost" onClick={onCancelUpdate}>
              Keep Existing Key
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-hover)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[var(--color-text-muted)]" />
          <span className="text-sm font-medium text-[var(--color-text-main)]">
            Steam Web API Key (Workshop Search)
          </span>
        </div>
        {hasSteamWebApiKey && !clearApiKeyOnSave ? (
          <Tag variant="subtle" color="success">
            API Key Stored & Encrypted
          </Tag>
        ) : (
          <Tag variant="subtle" color="default">
            {clearApiKeyOnSave ? 'Will Clear on Save' : 'Not Configured'}
          </Tag>
        )}
      </div>

      <p className="text-xs text-[var(--color-text-muted)]">
        Optional key used strictly server-side to query Steam Workshop keyword search. Generate a
        key at{' '}
        <a
          href="https://steamcommunity.com/dev/apikey"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[var(--color-primary)] hover:underline font-medium"
        >
          steamcommunity.com/dev/apikey
          <ExternalLink className="w-3 h-3" />
        </a>
        .
      </p>

      {bodyContent}
    </div>
  );
}

function resolveStorageVariant(freeBytes: number): ProgressBarVariant {
  if (freeBytes < STEAM_STORAGE_DANGER_FREE_BYTES) {
    return 'danger';
  }
  if (freeBytes <= STEAM_STORAGE_WARNING_FREE_BYTES) {
    return 'warning';
  }
  return 'success';
}

function renderWorkshopCapacityBar(storage?: { totalBytes: number; freeBytes: number }) {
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

interface SteamSettingsFormProps {
  settings: SteamSettingsDto;
  onClearSession: () => void;
  isClearingSession: boolean;
  onLoginSession: () => void;
  isLoggingIn: boolean;
  onRunDiagnostics: () => void;
  isRunningDiagnostics: boolean;
  failureMessage: string | null;
}

function SteamSettingsForm({
  settings,
  onClearSession,
  isClearingSession,
  onLoginSession,
  isLoggingIn,
  onRunDiagnostics,
  isRunningDiagnostics,
  failureMessage,
}: SteamSettingsFormProps) {
  const queryClient = useQueryClient();

  const [authMode, setAuthMode] = useState<'anonymous' | 'account'>(settings.authMode);
  const [steamUsername, setSteamUsername] = useState(settings.steamUsername || '');
  const [steamPassword, setSteamPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const [steamCmdPath, setSteamCmdPath] = useState(settings.steamCmdPath);
  const [steamWorkshopPath, setSteamWorkshopPath] = useState(settings.steamWorkshopPath);
  const [steamMetaPath, setSteamMetaPath] = useState(settings.steamMetaPath);

  const [gameServerAppId, setGameServerAppId] = useState(settings.gameServerAppId);
  const [workshopAppId, setWorkshopAppId] = useState(settings.workshopAppId);
  const [useCustomBranch, setUseCustomBranch] = useState(
    settings.branch !== 'public' || settings.hasBranchPassword,
  );
  const [branch, setBranch] = useState(settings.branch);
  const [branchPassword, setBranchPassword] = useState('');
  const [isChangingBranchPassword, setIsChangingBranchPassword] = useState(false);

  const [steamWebApiKey, setSteamWebApiKey] = useState('');
  const [isUpdatingApiKey, setIsUpdatingApiKey] = useState(false);
  const [clearApiKeyOnSave, setClearApiKeyOnSave] = useState(false);

  const updateInFlightRef = useRef(false);

  const updateMutation = useMutation({
    mutationFn: (dto: UpdateSteamSettingsDto) => apiClient.steam.updateSettings(dto),
    onSuccess: updated => {
      queryClient.setQueryData(['steam-settings'], updated);
      notifySuccess('STEAM_SETTINGS_UPDATED');
      setIsChangingPassword(false);
      setIsChangingBranchPassword(false);
      setIsUpdatingApiKey(false);
      setClearApiKeyOnSave(false);
      setSteamPassword('');
      setBranchPassword('');
      setSteamWebApiKey('');
      markSaved();
    },
    onError: (err: Error) => {
      reportServerErrors(err);
      notifyApiError(err, 'Failed to Save Steam Settings');
    },
    onSettled: () => {
      updateInFlightRef.current = false;
    },
  });

  const values: SteamFormValues = {
    authMode,
    steamUsername,
    steamPassword,
    isChangingPassword,
    steamCmdPath,
    steamWorkshopPath,
    steamMetaPath,
    gameServerAppId,
    workshopAppId,
    useCustomBranch,
    branch,
    branchPassword,
    isChangingBranchPassword,
    steamWebApiKey,
    clearApiKeyOnSave,
  };
  const {
    registerForm,
    hasChanges,
    errors: fieldErrors,
    handleSubmit,
    reportServerErrors,
    markSaved,
  } = useEditableForm({
    values,
    baseline: toSteamFormValues(settings),
    toPayload: v => buildSteamSettingsDto(v, settings),
    validate: v =>
      resolveAccountErrors(v.authMode, v.steamUsername, v.steamPassword, settings.hasPassword),
    isPending: updateMutation.isPending,
  });

  const submitValidForm = () => {
    if (updateInFlightRef.current) return;
    updateInFlightRef.current = true;
    updateMutation.mutate(buildSteamSettingsDto(values, settings));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[var(--color-border)]">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
              Steam CMD & Workshop
            </h1>
            {getSessionBadge(settings.sessionStatus)}
          </div>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Manage SteamCMD binary pathing, workshop storage volumes, encrypted credentials, and
            branch targets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            leftIcon={Trash2}
            onClick={onClearSession}
            isLoading={isClearingSession}
          >
            Clear Session Tokens
          </Button>
          <Button
            variant="secondary"
            leftIcon={Terminal}
            onClick={onRunDiagnostics}
            isLoading={isRunningDiagnostics}
          >
            Run Diagnostics
          </Button>
          <SaveButton
            leftIcon={Save}
            hasChanges={hasChanges}
            isPending={updateMutation.isPending}
            onClick={e => handleSubmit(e, submitValidForm)}
          >
            Save Changes
          </SaveButton>
        </div>
      </div>

      {/* Session Status Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-[var(--color-primary-light)] text-[var(--color-primary)]">
            <Fingerprint className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-[var(--color-text-main)]">
              SteamCMD Authentication Session
            </div>
            <div className="text-xs text-[var(--color-text-muted)]">
              Cached session tickets enable automated headless mod updates without interactive
              prompts
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {getSessionBadge(settings.sessionStatus)}
          {settings.authMode === 'account' &&
            settings.hasPassword &&
            (settings.sessionStatus === 'AUTHENTICATED' ? (
              <Button
                variant="secondary"
                leftIcon={Trash2}
                onClick={onClearSession}
                isLoading={isClearingSession}
              >
                Clear Session
              </Button>
            ) : (
              <Button
                variant="primary"
                leftIcon={Fingerprint}
                onClick={onLoginSession}
                isLoading={isLoggingIn}
              >
                Authenticate Session
              </Button>
            ))}
        </div>
      </div>

      {failureMessage && (
        <p
          role="alert"
          className="text-sm px-4 py-3 rounded-xl border border-[var(--color-status-danger-border)] bg-[var(--color-status-danger-light)] text-[var(--color-status-danger)]"
        >
          {failureMessage}
        </p>
      )}

      {/* Form Grid: 3 Cards */}
      <form
        ref={registerForm}
        noValidate
        onSubmit={e => handleSubmit(e, submitValidForm)}
        className="space-y-6"
      >
        {/* Card 1: Steam Authentication & Credential Vault */}
        <Card
          title="Steam Authentication & Credential Vault"
          subtitle="Configure login mode and encrypted credentials (AES-256-GCM vault) for workshop synchronization"
        >
          <div className="space-y-4 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Authentication Mode"
                options={AUTH_MODE_OPTIONS}
                value={authMode}
                onChange={val => {
                  setAuthMode(val as 'anonymous' | 'account');
                }}
              />

              {authMode === 'account' && (
                <Input
                  label="Steam Username"
                  placeholder="e.g. dayz_server_operator"
                  value={steamUsername}
                  error={fieldErrors.steamUsername}
                  onChange={e => {
                    setSteamUsername(e.target.value);
                  }}
                />
              )}
            </div>

            {authMode === 'account' && (
              <div className="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-hover)] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[var(--color-text-muted)]" />
                    <span className="text-sm font-medium text-[var(--color-text-main)]">
                      Account Password Vault
                    </span>
                  </div>
                  {settings.hasPassword && !isChangingPassword ? (
                    <Tag variant="subtle" color="success">
                      Password Stored & Encrypted
                    </Tag>
                  ) : (
                    <Tag variant="subtle" color="warning">
                      {settings.hasPassword ? 'Updating Password' : 'No Password Stored'}
                    </Tag>
                  )}
                </div>

                {settings.hasPassword && !isChangingPassword ? (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-[var(--color-text-muted)] font-mono">
                      ••••••••••••••••
                    </span>
                    <Button variant="ghost" onClick={() => setIsChangingPassword(true)}>
                      Change Password
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <PasswordInput
                      label="Steam Account Password"
                      placeholder="Enter Steam password"
                      value={steamPassword}
                      error={fieldErrors.steamPassword}
                      onChange={e => {
                        setSteamPassword(e.target.value);
                      }}
                    />
                    {settings.hasPassword && (
                      <div className="flex justify-end">
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setIsChangingPassword(false);
                            setSteamPassword('');
                          }}
                        >
                          Keep Existing Password
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <SteamWebApiKeyVaultSection
              hasSteamWebApiKey={settings.hasSteamWebApiKey}
              isUpdatingApiKey={isUpdatingApiKey}
              clearApiKeyOnSave={clearApiKeyOnSave}
              steamWebApiKey={steamWebApiKey}
              error={fieldErrors.steamWebApiKey}
              onStartUpdate={() => setIsUpdatingApiKey(true)}
              onCancelUpdate={() => {
                setIsUpdatingApiKey(false);
                setSteamWebApiKey('');
              }}
              onMarkClear={() => {
                setClearApiKeyOnSave(true);
                setSteamWebApiKey('');
              }}
              onUndoClear={() => setClearApiKeyOnSave(false)}
              onChangeKey={val => {
                setSteamWebApiKey(val);
              }}
            />
          </div>
        </Card>

        {/* Card 2: Storage & Execution Paths */}
        <Card
          title="Filesystem & Workshop Storage Paths"
          subtitle="Local filesystem directories for the SteamCMD binary, workshop downloads, and session metadata"
        >
          <div className="space-y-4 pt-2">
            <div className="space-y-1">
              <Input
                label="SteamCMD Binary Path"
                placeholder="e.g. C:\steamcmd\steamcmd.exe or /usr/games/steamcmd"
                value={steamCmdPath}
                error={fieldErrors.steamCmdPath}
                onChange={e => {
                  setSteamCmdPath(e.target.value);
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
                value={steamWorkshopPath}
                error={fieldErrors.steamWorkshopPath}
                onChange={e => {
                  setSteamWorkshopPath(e.target.value);
                }}
              />
              <p className="text-xs text-[var(--color-text-muted)]">
                Directory where DayZ mods are downloaded. Needs capacity for 50GB–200GB+.
              </p>
              {renderWorkshopCapacityBar(settings.storageStats?.workshop)}
            </div>

            <div className="space-y-1">
              <Input
                label="SteamCMD Working Folder"
                placeholder="e.g. C:\DayZServer\steamapps"
                value={steamMetaPath}
                error={fieldErrors.steamMetaPath}
                onChange={e => {
                  setSteamMetaPath(e.target.value);
                }}
              />
              <p className="text-xs text-[var(--color-text-muted)]">
                Folder where SteamCMD runs are started. Session files are kept by SteamCMD next to
                its program, not here.
              </p>
            </div>
          </div>
        </Card>

        {/* Card 3: App IDs & Branch Configuration */}
        <Card
          title="DayZ Steam App IDs & Branch Targets"
          subtitle="App IDs and branch options used when updating DayZ server binaries and workshop items"
        >
          <div className="space-y-4 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Game Server App ID"
                options={APP_ID_OPTIONS}
                value={String(gameServerAppId)}
                onChange={val => {
                  setGameServerAppId(Number(val));
                }}
              />

              <Input
                label="Workshop App ID"
                type="number"
                placeholder="221100"
                value={workshopAppId}
                error={fieldErrors.workshopAppId}
                onChange={e => {
                  setWorkshopAppId(Number(e.target.value));
                }}
              />
            </div>

            <div className="pt-2 border-t border-[var(--color-border)]">
              <Toggle
                label="Custom / Pre-release Branch"
                description="Enable only to target a non-public DayZ branch or private password-protected beta."
                checked={useCustomBranch}
                onChange={e => {
                  const checked = e.target.checked;
                  setUseCustomBranch(checked);
                  if (!checked) {
                    setBranch('public');
                    setBranchPassword('');
                    setIsChangingBranchPassword(false);
                  }
                }}
              />
            </div>

            {useCustomBranch && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <Input
                  label="Branch"
                  placeholder="public"
                  value={branch}
                  error={fieldErrors.branch}
                  onChange={e => {
                    setBranch(e.target.value);
                  }}
                />

                {settings.hasBranchPassword && !isChangingBranchPassword ? (
                  <div className="p-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-hover)] flex items-center justify-between">
                    <div>
                      <div className="text-xs font-semibold text-[var(--color-text-muted)]">
                        Branch Password
                      </div>
                      <div className="text-xs font-mono text-[var(--color-text-main)]">
                        ••••••••
                      </div>
                    </div>
                    <Button variant="ghost" onClick={() => setIsChangingBranchPassword(true)}>
                      Change
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <PasswordInput
                      label="Branch Password (Optional)"
                      placeholder="Leave empty for public branch"
                      value={branchPassword}
                      error={fieldErrors.branchPassword}
                      onChange={e => {
                        setBranchPassword(e.target.value);
                      }}
                    />
                    {settings.hasBranchPassword && (
                      <div className="flex justify-end">
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setIsChangingBranchPassword(false);
                            setBranchPassword('');
                          }}
                        >
                          Keep Existing
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>
      </form>
    </div>
  );
}

export function SteamSettingsView() {
  const invalidateSteamSettings = useInvalidateSteamSettings();

  const { activeChallenge, authFailure, clearAuthFailure, respondToChallenge, abortChallenge } =
    useSteamAuthChallenge();

  const [isDiagOpen, setIsDiagOpen] = useState(false);
  const [diagResult, setDiagResult] = useState<SteamDiagnosticsResultDto | null>(null);
  const clearSessionInFlightRef = useRef(false);
  const loginSessionInFlightRef = useRef(false);
  const diagInFlightRef = useRef(false);

  const { data: settings } = useQuery<SteamSettingsDto>({
    queryKey: ['steam-settings'],
    queryFn: () => apiClient.steam.getSettings(),
  });

  const clearSessionMutation = useMutation({
    mutationFn: () => apiClient.steam.clearSession(),
    onSuccess: () => {
      invalidateSteamSettings();
      notifySuccess('STEAM_SESSION_CLEARED');
    },
    onError: (err: Error) => {
      notifyApiError(err, 'Failed to Clear Session Tokens');
    },
    onSettled: () => {
      clearSessionInFlightRef.current = false;
    },
  });

  const loginSessionMutation = useMutation({
    mutationFn: () => apiClient.steam.loginSession(),
    onSuccess: () => {
      notifyInfo(
        'Authentication Initiated',
        'SteamCMD is establishing an authenticated session. Follow any Steam Guard prompts on your screen or mobile device.',
      );
    },
    onError: (err: Error) => {
      notifyApiError(err, 'Failed to Initiate Steam Login');
    },
    onSettled: () => {
      loginSessionInFlightRef.current = false;
    },
  });

  const diagMutation = useMutation({
    mutationFn: () => apiClient.steam.runDiagnostics(),
    onMutate: () => {
      setDiagResult(null);
      setIsDiagOpen(true);
      notifyInfo(
        'Diagnostics Initiated',
        'Validating SteamCMD binary, storage volumes, and probing Valve network latency...',
      );
    },
    onSuccess: result => {
      setDiagResult(result);
      if (result.success) {
        notifySuccess('STEAM_DIAGNOSTICS_COMPLETED');
      } else {
        notifyApiError(
          new Error(
            'Diagnostics completed with issues. Review individual checks and execution logs below.',
          ),
          'Diagnostics Issues Detected',
        );
      }
    },
    onError: (err: Error) => {
      notifyApiError(err, 'Failed to Run SteamCMD Diagnostics');
    },
    onSettled: () => {
      diagInFlightRef.current = false;
    },
  });

  const handleClearSession = () => {
    if (clearSessionMutation.isPending || clearSessionInFlightRef.current) return;
    clearSessionInFlightRef.current = true;
    clearSessionMutation.mutate();
  };

  const handleLoginSession = () => {
    if (loginSessionMutation.isPending || loginSessionInFlightRef.current) return;
    loginSessionInFlightRef.current = true;
    clearAuthFailure();
    loginSessionMutation.mutate();
  };

  const handleRunDiagnostics = () => {
    if (diagMutation.isPending || diagInFlightRef.current) return;
    diagInFlightRef.current = true;
    diagMutation.mutate();
  };

  return (
    <PageContainer>
      {settings ? (
        <SteamSettingsForm
          key={`${settings.id}-${String(settings.updatedAt)}`}
          settings={settings}
          onClearSession={handleClearSession}
          isClearingSession={clearSessionMutation.isPending}
          onLoginSession={handleLoginSession}
          isLoggingIn={loginSessionMutation.isPending}
          onRunDiagnostics={handleRunDiagnostics}
          isRunningDiagnostics={diagMutation.isPending}
          failureMessage={authFailure ? resolveAuthFailureMessage(authFailure) : null}
        />
      ) : (
        <div className="py-12 flex justify-center text-sm text-[var(--color-text-muted)]">
          Loading Steam configuration...
        </div>
      )}

      {/* Reactive Steam Guard 2FA Modal */}
      <SteamGuardChallengeModal
        challenge={activeChallenge}
        onSubmitOtp={respondToChallenge}
        onAbort={abortChallenge}
      />

      {/* Steam Diagnostics Modal */}
      <SteamDiagnosticsModal
        isOpen={isDiagOpen}
        result={diagResult}
        isLoading={diagMutation.isPending}
        onClose={() => setIsDiagOpen(false)}
      />
    </PageContainer>
  );
}
