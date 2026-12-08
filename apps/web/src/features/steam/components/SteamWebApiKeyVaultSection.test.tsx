import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SteamWebApiKeyVaultSection } from './SteamWebApiKeyVaultSection';

function setup(overrides: Partial<React.ComponentProps<typeof SteamWebApiKeyVaultSection>> = {}) {
  const props = {
    hasSteamWebApiKey: false,
    isUpdatingApiKey: false,
    clearApiKeyOnSave: false,
    steamWebApiKey: '',
    onStartUpdate: vi.fn(),
    onCancelUpdate: vi.fn(),
    onMarkClear: vi.fn(),
    onUndoClear: vi.fn(),
    onChangeKey: vi.fn(),
    ...overrides,
  };
  render(<SteamWebApiKeyVaultSection {...props} />);
  return props;
}

describe('SteamWebApiKeyVaultSection', () => {
  it('shows an empty input and Not configured when no key is stored', () => {
    setup();
    expect(screen.getByText('Not configured')).toBeInTheDocument();
    expect(screen.queryByText('Not Configured')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Steam Web API Key')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Keep Existing Key' })).not.toBeInTheDocument();
  });

  it('forwards typed text to onChangeKey', () => {
    const props = setup();
    fireEvent.change(screen.getByLabelText('Steam Web API Key'), { target: { value: 'ABC' } });
    expect(props.onChangeKey).toHaveBeenCalledWith('ABC');
  });

  it('shows the inline error on the input', () => {
    setup({ error: 'Bad key' });
    expect(screen.getByText('Bad key')).toBeInTheDocument();
  });

  it('shows the stored state with Change Key and Clear Key', () => {
    const props = setup({ hasSteamWebApiKey: true });
    expect(screen.getByText('API Key Stored & Encrypted')).toBeInTheDocument();
    expect(screen.queryByLabelText('Steam Web API Key')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change Key' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear Key' }));
    expect(props.onStartUpdate).toHaveBeenCalledTimes(1);
    expect(props.onMarkClear).toHaveBeenCalledTimes(1);
  });

  it('offers Keep Existing Key while updating a stored key', () => {
    const props = setup({ hasSteamWebApiKey: true, isUpdatingApiKey: true });
    expect(screen.getByLabelText('Steam Web API Key')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep Existing Key' }));
    expect(props.onCancelUpdate).toHaveBeenCalledTimes(1);
  });

  it('shows the pending removal notice and undoes it', () => {
    const props = setup({ hasSteamWebApiKey: true, clearApiKeyOnSave: true });
    expect(screen.getByText('Will Clear on Save')).toBeInTheDocument();
    expect(
      screen.getByText('Stored Steam Web API key will be removed when you save changes.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep Existing Key' }));
    expect(props.onUndoClear).toHaveBeenCalledTimes(1);
  });

  it('links to the Steam API key page in a new tab', () => {
    setup();
    const link = screen.getByRole('link', { name: 'steamcommunity.com/dev/apikey' });
    expect(link).toHaveAttribute('href', 'https://steamcommunity.com/dev/apikey');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });
});
