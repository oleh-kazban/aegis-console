import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ModPresetDto } from '@aegis/api-contracts';

import { DiffPreview } from './DiffPreview';
import type { PresetDiff } from './import-preset.utils';

const preset: ModPresetDto = {
  steamWsMods: [
    { workshopId: '1', name: 'Alpha' },
    { workshopId: '2', name: 'Beta' },
  ],
  steamWsServerMods: [{ workshopId: '3', name: 'Gamma' }],
};

const diff: PresetDiff = {
  diffItems: [
    { workshopId: '1', name: 'Alpha', targetLabel: 'Client & Server', status: 'new' },
    { workshopId: '2', name: 'Beta', targetLabel: 'Client & Server', status: 'installed' },
    { workshopId: '9', name: 'Old', targetLabel: 'Client & Server', status: 'removed' },
  ],
  newCount: 5,
  installedCount: 2,
  removedCount: 7,
  duplicateCount: 1,
};

const counter = (label: string) => screen.getByText(label).nextElementSibling;

describe('DiffPreview', () => {
  it('shows the preset composition', () => {
    render(<DiffPreview preset={preset} diff={diff} strategy="merge" />);

    expect(screen.getByText('Diff Preview')).toBeInTheDocument();
    expect(screen.getByText('2 Client & Server')).toBeInTheDocument();
    expect(screen.getByText('1 Server-Only')).toBeInTheDocument();
  });

  it('shows To Add, Installed and Skipped counters in merge mode', () => {
    render(<DiffPreview preset={preset} diff={diff} strategy="merge" />);

    expect(counter('To Add')).toHaveTextContent('5');
    expect(counter('Installed')).toHaveTextContent('2');
    expect(counter('Skipped')).toHaveTextContent('3');
    expect(screen.queryByText('To Remove')).not.toBeInTheDocument();
  });

  it('shows the To Remove counter instead of Skipped in replace mode', () => {
    render(<DiffPreview preset={preset} diff={diff} strategy="replace" />);

    expect(counter('To Remove')).toHaveTextContent('7');
    expect(screen.queryByText('Skipped')).not.toBeInTheDocument();
  });

  it('shows the duplicate note, singular for one and plural for many', () => {
    const { rerender } = render(<DiffPreview preset={preset} diff={diff} strategy="merge" />);
    expect(screen.getByText(/1 duplicate preset entry will be ignored/)).toBeInTheDocument();

    rerender(
      <DiffPreview preset={preset} diff={{ ...diff, duplicateCount: 2 }} strategy="merge" />,
    );
    expect(screen.getByText(/2 duplicate preset entries will be ignored/)).toBeInTheDocument();
  });

  it('omits the duplicate note when there are no duplicates', () => {
    render(<DiffPreview preset={preset} diff={{ ...diff, duplicateCount: 0 }} strategy="merge" />);

    expect(screen.queryByText(/duplicate preset/)).not.toBeInTheDocument();
  });

  it('renders a row per item with its status tag', () => {
    render(<DiffPreview preset={preset} diff={diff} strategy="replace" />);

    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText(/ID: 1 /)).toBeInTheDocument();
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(screen.getByText('Already Installed')).toBeInTheDocument();
    expect(screen.getByText('Will be removed')).toBeInTheDocument();
    expect(screen.getByText('Old')).toBeInTheDocument();
  });
});
