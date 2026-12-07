import { Trans, useTranslation } from 'react-i18next';

import { Plus, Save } from 'lucide-react';

import type { ServerDetailDto } from '@aegis/api-contracts';
import { Button, StatusTag } from '@aegis/ui';
import { SaveButton } from '@aegis/web/components';
import { getServerStatusPresentation } from '@aegis/web/core';

interface ServerSettingsHeaderProps {
  detail: ServerDetailDto;
  hasChanges: boolean;
  isSaving: boolean;
  onAddServer: () => void;
}

export function ServerSettingsHeader({
  detail,
  hasChanges,
  isSaving,
  onAddServer,
}: ServerSettingsHeaderProps) {
  const { t } = useTranslation();
  const statusPresentation = getServerStatusPresentation(detail.status);

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[var(--color-border)]">
      <div>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('serverSettings.page.title')}
          </h1>
          <StatusTag status={statusPresentation.tagStatus} label={statusPresentation.label} />
        </div>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          <Trans
            i18nKey="serverSettings.page.subtitle"
            values={{ name: detail.name }}
            components={{ name: <span className="font-semibold text-[var(--color-text-main)]" /> }}
          />
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" leftIcon={Plus} onClick={onAddServer}>
          {t('serverSettings.page.addServer')}
        </Button>
        <SaveButton
          type="submit"
          form="server-settings-form"
          leftIcon={Save}
          hasChanges={hasChanges}
          isPending={isSaving}
        >
          {t('common.actions.saveChanges')}
        </SaveButton>
      </div>
    </div>
  );
}
