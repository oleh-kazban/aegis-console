import type { ServerDetailDto, UpdateServerDto } from '@aegis/api-contracts';
import { Notice } from '@aegis/ui';

import { type ServerSaveCallbacks, useServerSettingsForm } from '../hooks/useServerSettingsForm';

import { LaunchOptionsCard } from './launch-options/LaunchOptionsCard';
import { GeneralInfoCard } from './GeneralInfoCard';
import { NetworkRconCard } from './NetworkRconCard';
import { StoragePathsCard } from './StoragePathsCard';

interface ServerSettingsFormProps {
  detail: ServerDetailDto;
  onSave: (payload: UpdateServerDto, callbacks: ServerSaveCallbacks) => void;
  isSaving: boolean;
  onHasChangesChange: (hasChanges: boolean) => void;
}

export function ServerSettingsForm(props: ServerSettingsFormProps) {
  const { detail } = props;
  const {
    values,
    errors,
    hasChanges,
    isServerLocked,
    validationResult,
    isValidating,
    registerForm,
    setField,
    handleValidatePaths,
    handleSubmit,
  } = useServerSettingsForm(props);

  return (
    <form
      id="server-settings-form"
      ref={registerForm}
      noValidate
      onSubmit={handleSubmit}
      className="space-y-6"
    >
      {isServerLocked && (
        <Notice variant="warning" title="Server is Active — Configuration Locked">
          This server is currently <strong className="uppercase">{detail.status}</strong>. Server
          identity, network settings, credentials, file paths, and launch parameters are locked to
          prevent runtime state corruption. Only description and default instance assignment may be
          changed while active.
        </Notice>
      )}

      <GeneralInfoCard
        values={values}
        errors={errors}
        isServerLocked={isServerLocked}
        setField={setField}
      />

      <NetworkRconCard
        values={values}
        errors={errors}
        isServerLocked={isServerLocked}
        setField={setField}
      />

      {/* Storage & Paths Card */}
      <StoragePathsCard
        installPath={values.installPath}
        missionPath={values.missionPath}
        isServerLocked={isServerLocked}
        isValidating={isValidating}
        installPathError={errors.installPath}
        missionPathError={errors.missionPath}
        validationResult={validationResult}
        onChangeInstallPath={value => {
          setField('installPath', value);
        }}
        onMissionPathChange={value => {
          setField('missionPath', value);
        }}
        onValidatePaths={handleValidatePaths}
      />

      {/* Engine Launch Flags (DSM-00125) */}
      <LaunchOptionsCard
        serverId={detail.id}
        installPath={values.installPath.trim()}
        profilePath={detail.profilePath}
        gamePort={Number(values.gamePort)}
        value={values.launchOptions}
        onChange={value => setField('launchOptions', value)}
        errors={errors}
        disabled={isServerLocked}
        hasUnsavedChanges={hasChanges}
      />
    </form>
  );
}
