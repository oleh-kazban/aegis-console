import { type MouseEvent, useId } from 'react';
import { useTranslation } from 'react-i18next';

import { Play } from 'lucide-react';

import type { ServerSummaryDto } from '@aegis/api-contracts';
import { Button } from '@aegis/ui';

import { useStartServer } from '../useStartServer';

import { LifecycleActionTile } from './LifecycleActionTile';

export interface StartServerTileProps {
  server: ServerSummaryDto;
}

/**
 * Start control (DSM-00169). When starting is impossible the button stays focusable but inert
 * (`aria-disabled`) and says why as visible text above it.
 */
export function StartServerTile({ server }: StartServerTileProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const start = useStartServer(server);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (start.isInert) {
      event.preventDefault();
      return;
    }
    start.run();
  };

  return (
    <LifecycleActionTile
      title={t('maintenance.start.title')}
      description={t('maintenance.start.description')}
      hint={start.blocker}
      hintId={hintId}
      action={
        <Button
          variant="primary"
          leftIcon={Play}
          isLoading={start.isPending}
          aria-disabled={start.isInert || undefined}
          aria-describedby={start.blocker ? hintId : undefined}
          onClick={handleClick}
        >
          {t('maintenance.start.button')}
        </Button>
      }
    />
  );
}
