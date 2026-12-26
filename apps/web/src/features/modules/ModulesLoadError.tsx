import { useTranslation } from 'react-i18next';

import { Button, Notice } from '@aegis/ui';

export function ModulesLoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <Notice
      variant="danger"
      title={t('modules.page.loadFailed.title')}
      action={
        <Button variant="secondary" onClick={onRetry}>
          {t('modules.page.loadFailed.retry')}
        </Button>
      }
    >
      {t('modules.page.loadFailed.description')}
    </Notice>
  );
}
