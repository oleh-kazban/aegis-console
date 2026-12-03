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
});
