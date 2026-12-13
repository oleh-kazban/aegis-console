import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TimePicker } from './TimePicker';

describe('TimePicker', () => {
  it('renders placeholder when no value is provided and opens the time dialog', () => {
    const onChange = vi.fn();
    render(<TimePicker label="Daily time" onChange={onChange} />);

    const trigger = screen.getByRole('button', { name: /Daily time/i });
    expect(trigger).toHaveTextContent('Select time');

    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('listbox', { name: 'Hours' })).toBeInTheDocument();
    expect(screen.getByRole('listbox', { name: 'Minutes' })).toBeInTheDocument();
  });

  it('commits hour and minute selections in 24-hour HH:MM format', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <TimePicker label="Daily time" value="06:00" onChange={onChange} />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Daily time/i }));

    const hoursList = screen.getByRole('listbox', { name: 'Hours' });
    fireEvent.click(within(hoursList).getByRole('option', { name: '14' }));
    expect(onChange).toHaveBeenCalledWith('14:00');

    rerender(<TimePicker label="Daily time" value="14:00" onChange={onChange} />);
    const minutesList = screen.getByRole('listbox', { name: 'Minutes' });
    fireEvent.click(within(minutesList).getByRole('option', { name: '30' }));
    expect(onChange).toHaveBeenCalledWith('14:30');
  });

  it('respects minuteStep when building minute options', () => {
    render(<TimePicker label="Daily time" value="04:00" minuteStep={15} onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /Daily time/i }));
    const minutesList = screen.getByRole('listbox', { name: 'Minutes' });
    const options = within(minutesList).getAllByRole('option');
    expect(options.map(option => option.textContent)).toEqual(['00', '15', '30', '45']);
  });

  it('disables out-of-range hours and minutes based on minTime and maxTime', () => {
    render(
      <TimePicker
        label="Daily time"
        value="04:00"
        minTime="02:30"
        maxTime="05:15"
        minuteStep={15}
        onChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Daily time/i }));
    const hoursList = screen.getByRole('listbox', { name: 'Hours' });
    expect(within(hoursList).getByRole('option', { name: '01' })).toBeDisabled();
    expect(within(hoursList).getByRole('option', { name: '02' })).toBeEnabled();
    expect(within(hoursList).getByRole('option', { name: '05' })).toBeEnabled();
    expect(within(hoursList).getByRole('option', { name: '06' })).toBeDisabled();
  });

  it('clears the selected value via the clear button', () => {
    const onChange = vi.fn();
    render(<TimePicker label="Daily time" value="06:00" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Clear time' }));
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it('suppresses popup and clear button when disabled', () => {
    render(<TimePicker label="Daily time" value="06:00" disabled onChange={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: /Daily time/i });
    expect(trigger).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Clear time' })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders error text and marks trigger invalid', () => {
    render(
      <TimePicker
        label="Daily time"
        value="06:00"
        error="Duplicate schedule time."
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByText('Duplicate schedule time.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Daily time/i })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });
});
