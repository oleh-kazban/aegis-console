import { useTranslation } from 'react-i18next';

import { Plus, Server } from 'lucide-react';

import { Button } from '@aegis/ui';

export interface EmptyServersStateProps {
  onAddServer: () => void;
  className?: string;
}

export function EmptyServersState({ onAddServer, className = '' }: EmptyServersStateProps) {
  const { t } = useTranslation();
  return (
    <div
      data-testid="zero-state-banner"
      className={`p-8 rounded-2xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] text-center space-y-4 ${className}`}
    >
      <div className="w-12 h-12 mx-auto rounded-full bg-[var(--color-primary)]/10 flex items-center justify-center text-[var(--color-primary)]">
        <Server className="w-6 h-6" />
      </div>
      <div className="max-w-md mx-auto space-y-1">
        <h2 className="text-base font-semibold text-[var(--color-text-main)]">
          {t('shell.emptyServers.title')}
        </h2>
        <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
          {t('shell.emptyServers.description')}
        </p>
      </div>
      <div className="pt-2">
        <Button variant="primary" leftIcon={Plus} onClick={onAddServer}>
          {t('shell.emptyServers.addServer')}
        </Button>
      </div>
    </div>
  );
}
