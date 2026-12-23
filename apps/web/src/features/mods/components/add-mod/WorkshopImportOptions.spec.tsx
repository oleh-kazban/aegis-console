import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MOD_LOAD_TARGET } from '@aegis/api-contracts';

import { WorkshopImportOptions } from './WorkshopImportOptions';

const renderOptions = (overrides: Partial<Parameters<typeof WorkshopImportOptions>[0]> = {}) => {
  const props = {
    loadTarget: MOD_LOAD_TARGET.CLIENT_SERVER,
    onLoadTargetChange: vi.fn(),
    markAsInstalled: false,
    onMarkAsInstalledChange: vi.fn(),
    markAsInstalledDescription: 'Initialize sync status as Up to date',
    ...overrides,
  };
  render(<WorkshopImportOptions {...props} />);
  return props;
};

describe('WorkshopImportOptions', () => {
  it('shows the Load Target select and the Mark as already installed toggle with its description', () => {
    renderOptions({ markAsInstalledDescription: 'Custom description' });

    expect(screen.getByLabelText('Load Target')).toBeInTheDocument();
    expect(screen.getByLabelText(/Mark as already installed/)).not.toBeChecked();
    expect(screen.getByText('Custom description')).toBeInTheDocument();
  });

  it('reports the chosen load target', async () => {
    const props = renderOptions();

    fireEvent.click(screen.getByLabelText('Load Target'));
    fireEvent.click(await screen.findByRole('option', { name: /Server Only/i }));

    expect(props.onLoadTargetChange).toHaveBeenCalledExactlyOnceWith(MOD_LOAD_TARGET.SERVER_ONLY);
  });

  it('reflects markAsInstalled in the toggle', () => {
    renderOptions({ markAsInstalled: true });

    expect(screen.getByLabelText(/Mark as already installed/)).toBeChecked();
  });

  it('reports the new checked state when the toggle is clicked', () => {
    const props = renderOptions();

    fireEvent.click(screen.getByLabelText(/Mark as already installed/));

    expect(props.onMarkAsInstalledChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  describe('install after add', () => {
    it('hides the install toggle when no change handler is given', () => {
      renderOptions();

      expect(screen.queryByLabelText(/Install via SteamCMD after adding/)).not.toBeInTheDocument();
    });

    it('shows the install toggle with the default hint', () => {
      renderOptions({ onInstallAfterAddChange: vi.fn(), installAfterAdd: true });

      expect(screen.getByLabelText(/Install via SteamCMD after adding/)).toBeChecked();
      expect(screen.getByText(/Downloads Workshop files, links @folder/)).toBeInTheDocument();
    });

    it('prefers a custom hint', () => {
      renderOptions({
        onInstallAfterAddChange: vi.fn(),
        installAfterAddHint: 'Custom install hint',
      });

      expect(screen.getByText('Custom install hint')).toBeInTheDocument();
    });

    it('is unchecked when installAfterAdd is not set', () => {
      renderOptions({ onInstallAfterAddChange: vi.fn() });

      expect(screen.getByLabelText(/Install via SteamCMD after adding/)).not.toBeChecked();
    });

    it('can be disabled', () => {
      renderOptions({ onInstallAfterAddChange: vi.fn(), installAfterAddDisabled: true });

      expect(screen.getByLabelText(/Install via SteamCMD after adding/)).toBeDisabled();
    });

    it('reports the new checked state when clicked', () => {
      const onInstallAfterAddChange = vi.fn();
      renderOptions({ onInstallAfterAddChange });

      fireEvent.click(screen.getByLabelText(/Install via SteamCMD after adding/));

      expect(onInstallAfterAddChange).toHaveBeenCalledExactlyOnceWith(true);
    });

    it('disables Mark as already installed while installing after add', () => {
      renderOptions({ onInstallAfterAddChange: vi.fn(), installAfterAdd: true });

      expect(screen.getByLabelText(/Mark as already installed/)).toBeDisabled();
    });
  });
});
