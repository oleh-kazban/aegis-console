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
