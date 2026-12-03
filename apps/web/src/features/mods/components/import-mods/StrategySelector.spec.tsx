import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { StrategySelector } from './StrategySelector';

describe('StrategySelector', () => {
  it('checks the radio of the current strategy', () => {
    render(<StrategySelector strategy="merge" disabled={false} onChange={vi.fn()} />);

    expect(screen.getByRole('radio', { name: /Merge with existing/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Replace all workshop mods/ })).not.toBeChecked();
  });

  it('checks the replace radio when the strategy is replace', () => {
    render(<StrategySelector strategy="replace" disabled={false} onChange={vi.fn()} />);

    expect(screen.getByRole('radio', { name: /Replace all workshop mods/ })).toBeChecked();
  });

  it('reports the chosen mode', () => {
    const onChange = vi.fn();
    render(<StrategySelector strategy="merge" disabled={false} onChange={onChange} />);

    fireEvent.click(screen.getByRole('radio', { name: /Replace all workshop mods/ }));

    expect(onChange).toHaveBeenCalledWith('replace');
  });

  it('disables both radios when disabled', () => {
    render(<StrategySelector strategy="merge" disabled onChange={vi.fn()} />);

    expect(screen.getByRole('radio', { name: /Merge with existing/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /Replace all workshop mods/ })).toBeDisabled();
  });
});
