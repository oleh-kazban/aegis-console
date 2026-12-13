import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TimePicker } from './TimePicker';

const trigger = () => screen.getByRole('button', { name: /^Daily time/ });
const pick = (column: 'Hours' | 'Minutes', label: string) =>
  fireEvent.click(
    within(screen.getByRole('listbox', { name: column })).getByRole('option', { name: label }),
  );
const nativeInput = (container: HTMLElement) =>
  container.querySelector('input[type="time"]') as HTMLInputElement;

describe('TimePicker field behaviour', () => {
  it('takes the first allowed minute when the current one is out of range for the hour', () => {
    const onChange = vi.fn();
    render(
      <TimePicker
        label="Daily time"
        value="06:00"
        minTime="05:30"
        minuteStep={15}
        onChange={onChange}
      />,
    );
    fireEvent.click(trigger());

    pick('Hours', '05');

    expect(onChange).toHaveBeenCalledWith('05:30');
  });

  it('completes an empty value from the first hour or minute picked', () => {
    const onChange = vi.fn();
    render(<TimePicker label="Daily time" minTime="05:30" minuteStep={15} onChange={onChange} />);
    fireEvent.click(trigger());

    pick('Hours', '07');
    pick('Minutes', '45');

    expect(onChange.mock.calls).toEqual([['07:00'], ['05:45']]);
  });

  it.each(['24:00', '12:60', '6:00', 'noon'])('shows the placeholder for the value "%s"', value => {
    render(<TimePicker label="Daily time" value={value} onChange={vi.fn()} />);

    expect(trigger()).toHaveTextContent('Select time');
  });

  it('closes on Done and returns focus to the field', async () => {
    const user = userEvent.setup();
    render(<TimePicker label="Daily time" value="06:00" onChange={vi.fn()} />);
    await user.click(trigger());

    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('closes on a second click of the field', () => {
    render(<TimePicker label="Daily time" onChange={vi.fn()} />);
    fireEvent.click(trigger());

    fireEvent.click(trigger());

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes when it becomes disabled, and stays closed when enabled again', () => {
    const { rerender } = render(<TimePicker label="Daily time" onChange={vi.fn()} />);
    fireEvent.click(trigger());

    rerender(<TimePicker label="Daily time" disabled onChange={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    rerender(<TimePicker label="Daily time" onChange={vi.fn()} />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is named by ariaLabel when there is no visible label', () => {
    render(<TimePicker ariaLabel="Restart time" onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Restart time' }));

    expect(screen.getByRole('dialog', { name: 'Restart time' })).toBeInTheDocument();
  });

  it('has a default name without a label or ariaLabel', () => {
    render(<TimePicker onChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Select time' })).toBeInTheDocument();
  });

  it.each([
    ['A time is required.', { required: true }],
    ['Select a time within the allowed range.', { value: '01:00', minTime: '02:00' }],
    ['Pick one.', { required: true, requiredMessage: 'Pick one.' }],
    ['Too early.', { value: '01:00', minTime: '02:00', rangeMessage: 'Too early.' }],
  ])('shows "%s" when form validation fails, and focuses the field', (message, props) => {
    const { container } = render(<TimePicker label="Daily time" onChange={vi.fn()} {...props} />);

    fireEvent.invalid(nativeInput(container));

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(trigger()).toHaveAttribute('aria-invalid', 'true');
    expect(trigger()).toHaveFocus();
  });

  it('drops the validation message once the value changes', () => {
    const { container, rerender } = render(
      <TimePicker label="Daily time" required onChange={vi.fn()} />,
    );
    fireEvent.invalid(nativeInput(container));

    rerender(<TimePicker label="Daily time" value="06:00" required onChange={vi.fn()} />);

    expect(screen.queryByText('A time is required.')).not.toBeInTheDocument();
  });
});
