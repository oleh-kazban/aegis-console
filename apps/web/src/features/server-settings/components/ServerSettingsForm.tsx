import { Trans, useTranslation } from 'react-i18next';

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
  const { t } = useTranslation();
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
        <Notice variant="warning" title={t('serverSettings.page.lockedTitle')}>
          <Trans
            i18nKey="serverSettings.page.lockedBody"
            values={{ status: t(`serverStatus.${detail.status}`) }}
            components={{ status: <strong className="uppercase" /> }}
          />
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
        savedRconPassword={detail.rconPassword ?? ''}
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
