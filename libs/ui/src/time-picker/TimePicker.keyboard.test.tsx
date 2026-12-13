import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TimePicker } from './TimePicker';
import type { TimePickerProps } from './TimePicker.types';

const column = (name: 'Hours' | 'Minutes') => screen.getByRole('listbox', { name });
const option = (name: 'Hours' | 'Minutes', label: string) =>
  within(column(name)).getByRole('option', { name: label });
const tabStops = (name: 'Hours' | 'Minutes') =>
  within(column(name))
    .getAllByRole('option')
    .filter(el => el.tabIndex === 0)
    .map(el => el.textContent);

async function open(props: Partial<TimePickerProps> = {}) {
  const user = userEvent.setup();
  render(<TimePicker label="Daily time" minuteStep={15} onChange={vi.fn()} {...props} />);
  await user.click(screen.getByRole('button', { name: /^Daily time/ }));
  return user;
}

// AC-7: keyboard behaviour of the two option columns.
describe('TimePicker keyboard', () => {
  it('focuses the selected hour when it opens', async () => {
    await open({ value: '10:30' });

    await waitFor(() => expect(option('Hours', '10')).toHaveFocus());
  });

  it('keeps one Tab stop per column, on the selected option', async () => {
    await open({ value: '10:30' });

    expect(tabStops('Hours')).toEqual(['10']);
    expect(tabStops('Minutes')).toEqual(['30']);
  });

  it('puts the Tab stop on the first option when the value is not one of the steps', async () => {
    await open({ value: '10:07' });

    expect(tabStops('Minutes')).toEqual(['00']);
  });

  it('puts the Tab stop on the first enabled option when nothing is selected', async () => {
    await open({ minTime: '05:30' });

    expect(tabStops('Hours')).toEqual(['05']);
    expect(tabStops('Minutes')).toEqual(['30']);
  });

  it('leaves each column with a single Tab press', async () => {
    const user = await open({ value: '10:30' });
    await waitFor(() => expect(option('Hours', '10')).toHaveFocus());

    await user.tab();
    expect(option('Minutes', '30')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus();
  });

  it.each([
    ['ArrowDown', '11'],
    ['ArrowUp', '09'],
    ['Home', '00'],
    ['End', '23'],
  ])('%s moves within the hour column to %s and takes the Tab stop along', async (key, hour) => {
    const user = await open({ value: '10:30' });
    await waitFor(() => expect(option('Hours', '10')).toHaveFocus());

    await user.keyboard(`{${key}}`);

    expect(option('Hours', hour)).toHaveFocus();
    expect(tabStops('Hours')).toEqual([hour]);
  });

  it('moves between hours and minutes with Right and Left', async () => {
    const user = await open({ value: '10:30' });
    await waitFor(() => expect(option('Hours', '10')).toHaveFocus());

    await user.keyboard('{ArrowRight}');
    expect(option('Minutes', '30')).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(option('Minutes', '30')).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(option('Hours', '10')).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(option('Hours', '10')).toHaveFocus();
  });

  it('returns to the last focused minute when coming back from the hours', async () => {
    const user = await open({ value: '10:30' });
    await waitFor(() => expect(option('Hours', '10')).toHaveFocus());

    await user.keyboard('{ArrowRight}{ArrowDown}{ArrowLeft}{ArrowRight}');

    expect(option('Minutes', '45')).toHaveFocus();
  });

  it('skips disabled hours at both ends', async () => {
    const user = await open({ value: '05:00', minTime: '05:00', maxTime: '07:00' });
    await waitFor(() => expect(option('Hours', '05')).toHaveFocus());

    await user.keyboard('{ArrowUp}');
    expect(option('Hours', '05')).toHaveFocus();
    await user.keyboard('{End}');
    expect(option('Hours', '07')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(option('Hours', '07')).toHaveFocus();
    await user.keyboard('{Home}');
    expect(option('Hours', '05')).toHaveFocus();
  });

  it.each(['altKey', 'ctrlKey', 'metaKey'])(
    'leaves arrow shortcuts with %s to the browser',
    async modifier => {
      await open({ value: '10:30' });
      await waitFor(() => expect(option('Hours', '10')).toHaveFocus());

      const unprevented = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].map(key =>
        fireEvent.keyDown(option('Hours', '10'), { key, [modifier]: true }),
      );

      expect(unprevented).toEqual([true, true, true, true]);
      expect(option('Hours', '10')).toHaveFocus();
    },
  );

  it('selects the focused option with Enter', async () => {
    const onChange = vi.fn();
    const user = await open({ value: '10:30', onChange });
    await waitFor(() => expect(option('Hours', '10')).toHaveFocus());

    await user.keyboard('{ArrowDown}{Enter}');

    expect(onChange).toHaveBeenCalledWith('11:30');
  });
});
