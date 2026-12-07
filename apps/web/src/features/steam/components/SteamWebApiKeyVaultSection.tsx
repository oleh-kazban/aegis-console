import { Trans, useTranslation } from 'react-i18next';

import { ExternalLink, KeyRound } from 'lucide-react';

import { Button, PasswordInput, Tag } from '@aegis/ui';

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

export function SteamWebApiKeyVaultSection({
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
  const { t } = useTranslation();
  let bodyContent: React.ReactNode;

  if (hasSteamWebApiKey && !isUpdatingApiKey && !clearApiKeyOnSave) {
    bodyContent = (
      <div className="flex items-center justify-between pt-1">
        <span className="text-xs text-[var(--color-text-muted)] font-mono">••••••••••••••••</span>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onStartUpdate}>
            {t('steam.apiKey.change')}
          </Button>
          <Button variant="ghost" destructive onClick={onMarkClear}>
            {t('steam.apiKey.clear')}
          </Button>
        </div>
      </div>
    );
  } else if (clearApiKeyOnSave) {
    bodyContent = (
      <div className="flex items-center justify-between pt-1">
        <span className="text-xs text-[var(--color-status-warning)]">
          {t('steam.apiKey.clearPending')}
        </span>
        <Button variant="ghost" onClick={onUndoClear}>
          {t('steam.apiKey.keep')}
        </Button>
      </div>
    );
  } else {
    bodyContent = (
      <div className="space-y-2">
        <PasswordInput
          label={t('steam.apiKey.label')}
          placeholder={t('steam.apiKey.placeholder')}
          value={steamWebApiKey}
          error={error}
          onChange={e => onChangeKey(e.target.value)}
        />
        {hasSteamWebApiKey && (
          <div className="flex justify-end">
            <Button variant="ghost" onClick={onCancelUpdate}>
              {t('steam.apiKey.keep')}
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
            {t('steam.apiKey.title')}
          </span>
        </div>
        {hasSteamWebApiKey && !clearApiKeyOnSave ? (
          <Tag variant="subtle" color="success">
            {t('steam.apiKey.stored')}
          </Tag>
        ) : (
          <Tag variant="subtle" color="default">
            {clearApiKeyOnSave ? t('steam.apiKey.willClear') : t('steam.apiKey.notConfigured')}
          </Tag>
        )}
      </div>

      <p className="text-xs text-[var(--color-text-muted)]">
        <Trans
          t={t}
          i18nKey="steam.apiKey.help"
          components={{
            site: (
              <a
                href="https://steamcommunity.com/dev/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[var(--color-primary)] hover:underline font-medium"
              />
            ),
            icon: <ExternalLink className="w-3 h-3" />,
          }}
        />
      </p>

      {bodyContent}
    </div>
  );
}
