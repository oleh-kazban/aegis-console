import type { Meta, StoryObj } from '@storybook/react-vite';
import { Download, Power, RefreshCw, Sliders, Trash2 } from 'lucide-react';

import { DotsFloatingMenu } from './DotsFloatingMenu';

const meta: Meta<typeof DotsFloatingMenu> = {
  title: 'Navigation/DotsFloatingMenu',
  component: DotsFloatingMenu,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component:
          'Select is for a form field. DotsFloatingMenu is for the actions of a row or toolbar: each option runs a callback and nothing is selected. Every option needs a stable id; options can be disabled and arrow keys skip them.',
      },
    },
  },
};

export default meta;

export const DefaultActionMenu: StoryObj = {
  render: () => (
    <div className="flex h-56 items-start justify-center p-8">
      <DotsFloatingMenu
        ariaLabel="Server row actions"
        options={[
          {
            id: 'option-1',
            label: 'Restart Process',
            icon: <RefreshCw className="h-3.5 w-3.5 text-[var(--color-primary)]" />,
            onSelect: () => console.log('Restart clicked'),
          },
          {
            id: 'option-2',
            label: 'Download RPT Logs',
            icon: <Download className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />,
            onSelect: () => console.log('Download logs clicked'),
          },
          {
            id: 'option-3',
            label: 'Force Kill (#shutdown)',
            icon: <Power className="h-3.5 w-3.5 text-[var(--color-status-warning)]" />,
            onSelect: () => console.log('Force kill clicked'),
          },
          {
            id: 'option-4',
            label: 'Delete Instance',
            icon: <Trash2 className="h-3.5 w-3.5 text-[var(--color-status-danger)]" />,
            destructive: true,
            onSelect: () => console.log('Delete clicked'),
          },
        ]}
      />
    </div>
  ),
};

export const CustomTriggerIcon: StoryObj = {
  render: () => (
    <div className="flex h-56 items-start justify-center p-8">
      <DotsFloatingMenu
        ariaLabel="Filter settings"
        icon={<Sliders className="h-4 w-4" />}
        options={[
          {
            id: 'option-5',
            label: 'Show Only Active Players',
            onSelect: () => console.log('Filter active'),
          },
          {
            id: 'option-6',
            label: 'Show Empty Servers',
            onSelect: () => console.log('Filter empty'),
          },
          {
            id: 'option-7',
            label: 'Reset Filters',
            disabled: true,
            onSelect: () => console.log('Reset'),
          },
        ]}
      />
    </div>
  ),
};

export const Disabled: StoryObj = {
  render: () => (
    <div className="flex h-56 items-start justify-center p-8">
      <DotsFloatingMenu
        disabled
        ariaLabel="Disabled server actions"
        options={[
          {
            id: 'option-8',
            label: 'View Details',
            onSelect: () => console.log('View'),
          },
        ]}
      />
    </div>
  ),
};

export const WithDisabledOption: StoryObj = {
  render: () => (
    <div className="flex h-56 items-start justify-center p-8">
      <DotsFloatingMenu
        ariaLabel="Row actions"
        options={[
          { id: 'edit', label: 'Edit', onSelect: () => console.log('Edit') },
          { id: 'move-up', label: 'Move up', disabled: true, onSelect: () => console.log('Up') },
          { id: 'delete', label: 'Delete', destructive: true, onSelect: () => console.log('Del') },
        ]}
      />
    </div>
  ),
};
