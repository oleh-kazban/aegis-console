import { type ComponentProps, createRef } from 'react';

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatePicker } from './DatePicker';

describe('DatePicker', () => {
  it('renders trigger with placeholder when no value is selected', () => {
    render(<DatePicker label="Backup date" placeholder="Select backup date" onChange={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: /backup date/i });
    expect(trigger).toHaveTextContent('Select backup date');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('renders formatted date when value is provided', () => {
    render(<DatePicker label="Backup date" value="2025-10-25" onChange={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: /backup date/i });
    expect(trigger).toHaveTextContent(/oct 25, 2025/i);
  });

  it('toggles calendar popup on trigger click', async () => {
    const user = userEvent.setup();
    render(<DatePicker label="Backup date" value="2025-10-25" onChange={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: /backup date/i });
    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: /select date/i })).toBeInTheDocument();
  });

  it('clears selected date when clear button is clicked', async () => {
    const user = userEvent.setup();
    const handleChange = vi.fn();

    render(<DatePicker value="2025-10-25" onChange={handleChange} />);

    const clearButton = screen.getByRole('button', { name: /clear date/i });
    expect(clearButton.className.split(/\s+/)).toContain('absolute');
    expect(clearButton.className.split(/\s+/)).not.toContain('relative');
    await user.click(clearButton);

    expect(handleChange).toHaveBeenCalledWith(undefined);
  });

  it('selects date in calendar and invokes onChange', async () => {
    const user = userEvent.setup();
    const handleChange = vi.fn();

    render(<DatePicker label="Backup date" value="2025-10-25" onChange={handleChange} />);

    const trigger = screen.getByRole('button', { name: /backup date/i });
    await user.click(trigger);

    const dayButton = screen.getByRole('button', { name: /october 20/i });
    await user.click(dayButton);

    expect(handleChange).toHaveBeenCalledWith('2025-10-20');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders validation error and links aria-describedby with danger token color class', () => {
    render(
      <DatePicker
        id="schedule-date"
        label="Maintenance Date"
        error="Date must be in the future"
        onChange={vi.fn()}
      />,
    );

    const trigger = screen.getByRole('button', { name: /maintenance date/i });
    expect(trigger).toHaveAttribute('aria-invalid', 'true');
    expect(trigger).toHaveAttribute('aria-describedby', 'schedule-date-error');
    const errorEl = screen.getByText('Date must be in the future');
    expect(errorEl).toBeInTheDocument();
    expect(errorEl).toHaveClass('text-[var(--color-status-danger)]');
  });

  it('supports disabled state and suppresses popup', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<DatePicker label="Backup date" disabled onChange={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: /backup date/i });
    expect(trigger).toBeDisabled();

    await user.click(trigger);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Close when becoming disabled while open
    rerender(<DatePicker label="Backup date" onChange={vi.fn()} />);
    const activeTrigger = screen.getByRole('button', { name: /backup date/i });
    await user.click(activeTrigger);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    rerender(<DatePicker label="Backup date" disabled onChange={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('handles minDate and maxDate restrictions', () => {
    render(
      <DatePicker
        label="Backup date"
        minDate="2025-10-01"
        maxDate="2025-10-31"
        value="2025-10-15"
        onChange={vi.fn()}
      />,
    );

    const trigger = screen.getByRole('button', { name: /backup date/i });
    expect(trigger).toHaveTextContent(/oct 15, 2025/i);
  });

  it('handles native form invalid validation message with danger status color class', () => {
    const { container } = render(<DatePicker required onChange={vi.fn()} />);

    const hiddenInput = container.querySelector('input[type="date"]');
    expect(hiddenInput).toBeInTheDocument();

    if (hiddenInput) {
      fireEvent.invalid(hiddenInput);
    }

    const message = screen.getByText(/a date is required/i);
    expect(message).toBeInTheDocument();
    expect(message).toHaveClass('text-[var(--color-status-danger)]');
  });

  it('submits form with date value from hidden input without button name interference', () => {
    let submittedData: Record<string, string> = {};
    const handleSubmit = (e: React.SubmitEvent<HTMLFormElement>) => {
      e.preventDefault();
      const formData = new FormData(e.currentTarget);
      submittedData = Object.fromEntries(formData.entries()) as Record<string, string>;
    };

    render(
      <form onSubmit={handleSubmit} data-testid="test-form">
        <DatePicker name="eventDate" label="Event date" value="2025-10-25" onChange={vi.fn()} />
        <button type="submit">Submit</button>
      </form>,
    );

    const trigger = screen.getByRole('button', { name: /event date/i });
    expect(trigger).not.toHaveAttribute('name');

    fireEvent.submit(screen.getByTestId('test-form'));
    expect(submittedData).toEqual({ eventDate: '2025-10-25' });
  });

  it('forwards React 19 ref to trigger button', () => {
    const ref = createRef<HTMLButtonElement>();
    render(<DatePicker ref={ref} onChange={vi.fn()} />);

    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });

  it('applies className directly to the trigger button', () => {
    render(<DatePicker className="custom-trigger-class" label="Backup date" onChange={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: /backup date/i });
    expect(trigger).toHaveClass('custom-trigger-class');
  });

  describe('R-CMP-3: label, locale, messages, focus', () => {
    it('names the trigger by the visible label when no ariaLabel is given', () => {
      render(<DatePicker label="Backup snapshot date" onChange={vi.fn()} />);

      expect(screen.getByRole('button', { name: /backup snapshot date/i })).toBeInTheDocument();
    });

    it('names the trigger by the visible label, not by an aria-label that replaces it', () => {
      render(<DatePicker label="Backup snapshot date" value="2025-10-25" onChange={vi.fn()} />);

      const trigger = screen.getByRole('button', { name: /backup snapshot date/i });
      expect(trigger).not.toHaveAttribute('aria-label');
      expect(trigger).toHaveAttribute('aria-labelledby');
    });

    it('starts the weekday header on Monday for locale de', async () => {
      const user = userEvent.setup();
      render(<DatePicker label="Datum" locale="de" value="2025-10-25" onChange={vi.fn()} />);

      await user.click(screen.getByRole('button', { expanded: false }));

      const headers = screen.getAllByRole('columnheader', { hidden: true });
      expect(headers[0]).toHaveTextContent(/^Mo/);
    });

    it('lets weekStartsOn override the locale week start', async () => {
      const user = userEvent.setup();
      render(
        <DatePicker
          label="Datum"
          locale="de"
          weekStartsOn={0}
          value="2025-10-25"
          onChange={vi.fn()}
        />,
      );

      await user.click(screen.getByRole('button', { expanded: false }));

      expect(screen.getAllByRole('columnheader', { hidden: true })[0]).toHaveTextContent(/^So/);
    });

    it('starts the week on the given day without a locale', async () => {
      const user = userEvent.setup();
      render(
        <DatePicker label="Event day" weekStartsOn={1} value="2025-10-25" onChange={vi.fn()} />,
      );

      await user.click(screen.getByRole('button', { expanded: false }));

      expect(screen.getAllByRole('columnheader', { hidden: true })[0]).toHaveTextContent(/^Mo/);
    });

    it('renders the month caption in the Ukrainian locale', async () => {
      const user = userEvent.setup();
      render(<DatePicker label="Дата" locale="uk" value="2025-10-25" onChange={vi.fn()} />);

      await user.click(screen.getByRole('button', { expanded: false }));

      expect(screen.getByRole('dialog')).toHaveTextContent(/жовтень/i);
    });

    it('uses the requiredMessage prop for a missing required value', () => {
      const { container } = render(
        <DatePicker required requiredMessage="Bitte ein Datum waehlen." onChange={vi.fn()} />,
      );

      fireEvent.invalid(container.querySelector('input[type="date"]') as HTMLInputElement);

      expect(screen.getByText('Bitte ein Datum waehlen.')).toBeInTheDocument();
      expect(screen.queryByText(/a date is required/i)).not.toBeInTheDocument();
    });

    it('uses the rangeMessage prop for a value outside the allowed range', () => {
      const { container } = render(
        <DatePicker
          required
          value="2025-09-01"
          minDate="2025-10-01"
          rangeMessage="Datum ausserhalb des Bereichs."
          onChange={vi.fn()}
        />,
      );

      fireEvent.invalid(container.querySelector('input[type="date"]') as HTMLInputElement);

      expect(screen.getByText('Datum ausserhalb des Bereichs.')).toBeInTheDocument();
    });

    it('defaults the range message to English', () => {
      const { container } = render(
        <DatePicker required value="2025-09-01" minDate="2025-10-01" onChange={vi.fn()} />,
      );

      fireEvent.invalid(container.querySelector('input[type="date"]') as HTMLInputElement);

      expect(screen.getByText('Select a date within the allowed range.')).toBeInTheDocument();
    });

    it('focuses the selected day button when the calendar opens', async () => {
      const user = userEvent.setup();
      render(<DatePicker label="Backup date" value="2025-10-25" onChange={vi.fn()} />);

      await user.click(screen.getByRole('button', { expanded: false }));

      const day = within(screen.getByRole('dialog')).getByRole('button', { name: /october 25/i });
      await waitFor(() => expect(day).toHaveFocus());
      expect(day.closest('[role="gridcell"]')).not.toBeNull();
    });

    describe('focus on open with a fixed today (2025-06-10)', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2025, 5, 10, 12, 0, 0));
      });
      afterEach(() => {
        vi.useRealTimers();
      });

      const openAndGetFocusedDay = async (props: Partial<ComponentProps<typeof DatePicker>>) => {
        const user = userEvent.setup();
        render(<DatePicker label="Backup date" onChange={vi.fn()} {...props} />);
        await user.click(screen.getByRole('button', { expanded: false }));
        const dialog = screen.getByRole('dialog');
        await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
        return document.activeElement as HTMLElement;
      };

      it('focuses the selected day even when today is also in the visible month', async () => {
        const focused = await openAndGetFocusedDay({ value: '2025-06-20' });

        expect(focused).toHaveTextContent(/^20$/);
      });

      it('focuses the first enabled day when the selected date is outside min and max', async () => {
        const focused = await openAndGetFocusedDay({
          value: '2025-06-20',
          minDate: '2025-06-12',
          maxDate: '2025-06-15',
        });

        expect(focused).toHaveTextContent(/^12$/);
      });

      it('focuses the first enabled day when there is no value and today is disabled', async () => {
        const focused = await openAndGetFocusedDay({ minDate: '2025-06-12' });

        expect(focused).toHaveTextContent(/^12$/);
      });
    });

    it('keeps the clear button at least 24px with a visible focus style', () => {
      render(<DatePicker label="Backup date" value="2025-10-25" onChange={vi.fn()} />);

      const classes = screen.getByRole('button', { name: /clear date/i }).className;
      expect(classes).toMatch(/(?:^|\s)min-h-[6-9](?:\s|$)/);
      expect(classes).toMatch(/(?:^|\s)min-w-[6-9](?:\s|$)/);
      expect(classes).toMatch(/focus-visible:/);
    });
  });
});
