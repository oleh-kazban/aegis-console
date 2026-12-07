import { useTranslation } from 'react-i18next';

import { Check, FilePlus2, History, ListChecks, Pencil, Save } from 'lucide-react';

import { Button } from '@aegis/ui';

import type { ConfigEditorMode, ConfigEditSession } from './server-config.types';
import type { ConfigPendingAction } from './useConfigEditSession';

export interface ConfigCardActionsProps {
  mode: ConfigEditorMode;
  session: ConfigEditSession;
  pendingAction: ConfigPendingAction;
  isDirty: boolean;
  hasBlockingErrors: boolean;
  showHistory: boolean;
  onToggleHistory: () => void;
  onEdit: () => void;
  onCreateFromTemplate: () => void;
  onValidate: () => void;
  onSave: () => void;
  onDone: () => void;
}

export function ConfigCardActions({
  mode,
  session,
  pendingAction,
  isDirty,
  hasBlockingErrors,
  showHistory,
  onToggleHistory,
  onEdit,
  onCreateFromTemplate,
  onValidate,
  onSave,
  onDone,
}: ConfigCardActionsProps) {
  const { t } = useTranslation();
  const isBusy = pendingAction !== null || session.status === 'acquiring';

  if (mode.kind === 'missing') {
    return (
      <Button
        type="button"
        variant="primary"
        leftIcon={FilePlus2}
        disabled={mode.serverRunning || isBusy}
        isLoading={pendingAction === 'template'}
        onClick={onCreateFromTemplate}
      >
        {t('serverSettings.config.createFromTemplate')}
      </Button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="secondary"
        leftIcon={History}
        aria-expanded={showHistory}
        onClick={onToggleHistory}
      >
        {t('serverSettings.config.history')}
      </Button>
      {mode.kind === 'editing' ? (
        <>
          <Button
            type="button"
            variant="secondary"
            leftIcon={ListChecks}
            disabled={isBusy}
            isLoading={pendingAction === 'validate'}
            onClick={onValidate}
          >
            {t('serverSettings.config.validate')}
          </Button>
          <Button
            type="button"
            variant="primary"
            leftIcon={Save}
            disabled={!isDirty || hasBlockingErrors || isBusy}
            isLoading={pendingAction === 'save'}
            onClick={onSave}
          >
            {t('common.actions.save')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            leftIcon={Check}
            disabled={isBusy}
            onClick={onDone}
          >
            {isDirty ? t('common.actions.cancel') : t('serverSettings.config.done')}
          </Button>
        </>
      ) : (
        <Button
          type="button"
          variant="primary"
          leftIcon={Pencil}
          disabled={mode.kind !== 'viewing' || isBusy}
          isLoading={session.status === 'acquiring'}
          onClick={onEdit}
        >
          {t('common.actions.edit')}
        </Button>
      )}
    </div>
  );
}
