import { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from '../button/Button';

import { TimePicker } from './TimePicker';
import type { TimePickerProps } from './TimePicker.types';

const meta: Meta<typeof TimePicker> = {
  title: 'Forms/TimePicker',
  component: TimePicker,
  parameters: {
    layout: 'centered',
  },
  argTypes: {
    label: {
      control: 'text',
      description: 'Form field label displayed above the trigger',
    },
    error: {
      control: 'text',
      description: 'Validation error message displaying danger state',
    },
    disabled: {
      control: 'boolean',
      description: 'Disables trigger button and suppresses popup overlay',
    },
    placeholder: {
      control: 'text',
      description: 'Placeholder label when no time is selected',
    },
    minuteStep: {
      control: 'select',
      options: [1, 5, 10, 15, 30],
      description: 'Minute granularity shown in the minute column',
    },
    ariaLabel: {
      control: 'text',
      description: 'Accessible name for screen readers',
    },
  },
  args: {
    disabled: false,
    minuteStep: 1,
  },
};

export default meta;

type Story = StoryObj<typeof TimePicker>;

function TimePickerDemo(props: Partial<TimePickerProps>) {
  const [time, setTime] = useState<string | undefined>(props.value);

  return (
    <div className="flex w-56 flex-col gap-3">
      <TimePicker
        ariaLabel={props.ariaLabel ?? 'Select time'}
        label={props.label}
        error={props.error}
        value={time}
        onChange={setTime}
        minTime={props.minTime}
        maxTime={props.maxTime}
        minuteStep={props.minuteStep}
        placeholder={props.placeholder ?? 'Select time...'}
        alignment={props.alignment ?? 'start'}
        disabled={props.disabled}
      />
      {time && (
        <p className="text-xs text-[var(--color-text-muted)]">
          Selected time: <span className="font-mono text-[var(--color-primary)]">{time}</span>
        </p>
      )}
    </div>
  );
}

export const Default: Story = {
  render: args => <TimePickerDemo {...args} />,
  args: {
    ariaLabel: 'Restart time',
    disabled: false,
  },
};

export const Preselected: Story = {
  render: args => <TimePickerDemo {...args} />,
  args: {
    ariaLabel: 'Daily restart time',
    value: '06:00',
    disabled: false,
  },
};

export const WithLabel: Story = {
  render: args => <TimePickerDemo {...args} />,
  args: {
    label: 'Daily time',
    value: '04:00',
    minuteStep: 5,
    disabled: false,
  },
};

export const WithMinuteStep: Story = {
  render: args => (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-[var(--color-text-muted)]">15-minute intervals</p>
      <TimePickerDemo minuteStep={15} value="16:30" {...args} />
    </div>
  ),
  args: {
    label: 'Maintenance window',
  },
};

export const WithTimeRangeConstraints: Story = {
  render: args => (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-[var(--color-text-muted)]">Allowed window: 02:00 to 08:30</p>
      <TimePickerDemo minTime="02:00" maxTime="08:30" minuteStep={15} value="04:00" {...args} />
    </div>
  ),
  args: {
    label: 'Off-peak restart',
  },
};

export const WithError: Story = {
  render: args => <TimePickerDemo {...args} />,
  args: {
    label: 'Daily time',
    value: '16:00',
    error: 'A restart is already scheduled for 16:00.',
  },
};

export const Disabled: Story = {
  render: args => <TimePickerDemo {...args} />,
  args: {
    label: 'Daily time',
    value: '04:00',
    disabled: true,
  },
};

function RequiredFormDemo() {
  const [time, setTime] = useState<string | undefined>(undefined);
  const [submitted, setSubmitted] = useState<string | null>(null);

  return (
    <form
      onSubmit={event => {
        event.preventDefault();
        setSubmitted(time ?? null);
      }}
      className="flex w-56 flex-col gap-3"
    >
      <TimePicker
        label="Daily restart time"
        name="restartTime"
        value={time}
        onChange={setTime}
        minuteStep={5}
        required
      />
      <Button type="submit" variant="primary">
        Save schedule
      </Button>
      {submitted && (
        <p className="text-xs text-[var(--color-text-muted)]">
          Submitted: <span className="font-mono text-[var(--color-primary)]">{submitted}</span>
        </p>
      )}
    </form>
  );
}

export const RequiredInForm: Story = {
  render: () => <RequiredFormDemo />,
};
