import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopResolvedItemDto } from '@aegis/api-contracts';

import { ResolvedWorkshopItemList } from './ResolvedWorkshopItemList';

const make = (
  workshopId: string,
  name: string,
  sizeBytes: number | null,
): WorkshopResolvedItemDto => ({
  workshopId,
  name,
  suggestedFolderName: `@${name}`,
  shortDescription: null,
  previewUrl: null,
  sizeBytes,
  remoteUpdatedAt: null,
});

const cf = make('1559212036', 'CF', 5 * 1024 * 1024);
const cot = make('1564026768', 'COT', null);

describe('ResolvedWorkshopItemList', () => {
  it('shows name, id, folder and formatted size of every item', () => {
    render(
      <ResolvedWorkshopItemList
        items={[cf, cot]}
        installedWorkshopIds={new Set()}
        selectedIds={new Set()}
        onToggleItem={vi.fn()}
      />,
    );

    expect(screen.getByText('CF')).toBeInTheDocument();
    expect(screen.getByText('ID: 1559212036')).toBeInTheDocument();
    expect(screen.getByText('@CF')).toBeInTheDocument();
    expect(screen.getByText('5.0 MB')).toBeInTheDocument();
    expect(screen.getByText('Unknown size')).toBeInTheDocument();
  });

  it('checks only the selected items', () => {
    render(
      <ResolvedWorkshopItemList
        items={[cf, cot]}
        installedWorkshopIds={new Set()}
        selectedIds={new Set([cf.workshopId])}
        onToggleItem={vi.fn()}
      />,
    );

    expect(screen.getByRole('checkbox', { name: 'Select CF' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select COT' })).not.toBeChecked();
  });

  it('shows an installed item checked and disabled with an Already added tag', () => {
    render(
      <ResolvedWorkshopItemList
        items={[cf, cot]}
        installedWorkshopIds={new Set([cf.workshopId])}
        selectedIds={new Set()}
        onToggleItem={vi.fn()}
      />,
    );

    const installed = screen.getByRole('checkbox', { name: 'Select CF' });
    expect(installed).toBeChecked();
    expect(installed).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Select COT' })).toBeEnabled();
    expect(screen.getAllByText('Already added')).toHaveLength(1);
  });

  it('reports the workshop id when an item is toggled', () => {
    const onToggleItem = vi.fn();
    render(
      <ResolvedWorkshopItemList
        items={[cf, cot]}
        installedWorkshopIds={new Set()}
        selectedIds={new Set()}
        onToggleItem={onToggleItem}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select COT' }));

    expect(onToggleItem).toHaveBeenCalledExactlyOnceWith(cot.workshopId);
  });
});
