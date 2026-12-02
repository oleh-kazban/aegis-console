import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  ArrowRight,
  Copy,
  Download,
  LayoutGrid,
  List,
  MoreHorizontal,
  Plus,
  Settings,
  SquarePen,
  Trash2,
  Upload,
} from 'lucide-react';

import { Button } from './Button';

const ICONS = { None: undefined, Plus, Upload, Download, ArrowRight, Settings, Trash2 };

const meta: Meta<typeof Button> = {
  title: 'Components/Button',
  component: Button,
  parameters: {
    layout: 'centered',
  },
  argTypes: {
    variant: {
      control: 'select',
      options: ['primary', 'secondary', 'ghost', 'text'],
      description: 'Visual stylistic variant of the button',
    },
    destructive: {
      control: 'boolean',
      description: 'Applies destructive/danger styling across any variant',
    },
    isLoading: {
      control: 'boolean',
      description: 'Displays a spinner and disables user interaction',
    },
    disabled: {
      control: 'boolean',
      description: 'Disables pointer events and reduces opacity',
    },
    leftIcon: {
      control: 'select',
      options: Object.keys(ICONS),
      mapping: ICONS,
      description: 'Leading icon of the labelled form',
    },
    rightIcon: {
      control: 'select',
      options: Object.keys(ICONS),
      mapping: ICONS,
      description: 'Trailing icon of the labelled form',
    },
    icon: {
      control: 'select',
      options: Object.keys(ICONS),
      mapping: ICONS,
      description: 'Icon of the icon-only form, which also requires aria-label',
    },
    fullWidth: {
      control: 'boolean',
      description: 'Expands the button to fill 100% of container width',
    },
  },
  args: {
    disabled: false,
  },
};

export default meta;

type Story = StoryObj<typeof Button>;

/* ====================================================================
   BASIC STORIES
   ==================================================================== */

export const Primary: Story = {
  args: {
    variant: 'primary',
    children: 'Add item',
    leftIcon: Plus,
  },
};

export const Secondary: Story = {
  args: {
    variant: 'secondary',
    children: 'Import XML',
    leftIcon: Upload,
  },
};

export const Ghost: Story = {
  args: {
    variant: 'ghost',
    children: 'Clear selection',
  },
};

export const Text: Story = {
  args: {
    variant: 'text',
    children: 'View all players',
    rightIcon: ArrowRight,
  },
};

export const Destructive: Story = {
  args: {
    variant: 'primary',
    destructive: true,
    children: 'Halt server',
    leftIcon: Trash2,
  },
};

export const Loading: Story = {
  args: {
    variant: 'primary',
    children: 'Saving changes',
    isLoading: true,
  },
};

/* ====================================================================
   COMPREHENSIVE VARIANTS & DESTRUCTIVE GALLERY
   ==================================================================== */

export const Disabled: Story = {
  args: {
    variant: 'primary',
    disabled: true,
    children: 'Disabled action',
    leftIcon: Plus,
  },
};

export const IconButton: Story = {
  args: {
    variant: 'secondary',
    leftIcon: Settings,
    'aria-label': 'Server settings',
  },
};

/* ====================================================================
   COMPREHENSIVE VARIANTS & DESTRUCTIVE GALLERY
   ==================================================================== */

export const AllVariants: Story = {
  parameters: {
    controls: { include: ['disabled', 'isLoading'] },
  },
  render: args => (
    <div className="space-y-6 p-6 max-w-2xl">
      <div>
        <h4 className="text-xs font-semibold text-[var(--color-text-muted)] uppercase mb-3">
          Standard Variants {args.disabled ? '(Disabled State)' : ''}
        </h4>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={args.disabled}
            isLoading={args.isLoading}
            variant="primary"
            leftIcon={Plus}
          >
            Primary
          </Button>
          <Button
            disabled={args.disabled}
            isLoading={args.isLoading}
            variant="secondary"
            leftIcon={Upload}
          >
            Secondary
          </Button>
          <Button disabled={args.disabled} isLoading={args.isLoading} variant="ghost">
            Ghost
          </Button>
          <Button
            disabled={args.disabled}
            isLoading={args.isLoading}
            variant="text"
            rightIcon={ArrowRight}
          >
            Text Action
          </Button>
        </div>
      </div>

      <div>
        <h4 className="text-xs font-semibold text-[var(--color-text-muted)] uppercase mb-3">
          Destructive Modifier (destructive: true) {args.disabled ? '(Disabled State)' : ''}
        </h4>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={args.disabled}
            isLoading={args.isLoading}
            variant="primary"
            destructive
            leftIcon={Trash2}
          >
            Primary Destructive
          </Button>
          <Button
            disabled={args.disabled}
            isLoading={args.isLoading}
            variant="secondary"
            destructive
            leftIcon={Trash2}
          >
            Secondary Destructive
          </Button>
          <Button
            disabled={args.disabled}
            isLoading={args.isLoading}
            variant="ghost"
            destructive
            leftIcon={Trash2}
          >
            Ghost Destructive
          </Button>
          <Button disabled={args.disabled} isLoading={args.isLoading} variant="text" destructive>
            Text Destructive (Kick)
          </Button>
        </div>
      </div>

      <div>
        <h4 className="text-xs font-semibold text-[var(--color-text-muted)] uppercase mb-3">
          Explicit Disabled Comparison (Static)
        </h4>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled leftIcon={Plus}>
            Primary Disabled
          </Button>
          <Button variant="secondary" disabled leftIcon={Upload}>
            Secondary Disabled
          </Button>
          <Button variant="ghost" disabled>
            Ghost Disabled
          </Button>
          <Button variant="text" disabled rightIcon={ArrowRight}>
            Text Disabled
          </Button>
          <Button variant="primary" destructive disabled leftIcon={Trash2}>
            Destructive Disabled
          </Button>
        </div>
      </div>
    </div>
  ),
};

/* ====================================================================
   CANONICAL GEOMETRY & ICON BUTTONS (Standard: 36px)
   ==================================================================== */

export const ButtonGeometry: Story = {
  name: 'Standard Geometry (36px)',
  parameters: {
    controls: { include: ['disabled', 'isLoading'] },
  },
  render: args => (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h4 className="text-xs font-semibold text-[var(--color-text-muted)] uppercase mb-3">
          Standard Buttons (Text + Icon) {args.disabled ? '(Disabled State)' : ''}
        </h4>
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            disabled={args.disabled}
            isLoading={args.isLoading}
            leftIcon={Download}
          >
            Standard Button (36px)
          </Button>
          <Button
            variant="primary"
            disabled={args.disabled}
            isLoading={args.isLoading}
            leftIcon={Download}
          >
            Primary Action (36px)
          </Button>
        </div>
      </div>

      <div>
        <h4 className="text-xs font-semibold text-[var(--color-text-muted)] uppercase mb-3">
          Square Icon Buttons (icon-only form)
        </h4>
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            disabled={args.disabled}
            isLoading={args.isLoading}
            icon={List}
            aria-label="List view"
          />
          <Button
            variant="secondary"
            disabled={args.disabled}
            isLoading={args.isLoading}
            icon={LayoutGrid}
            aria-label="Grid view"
          />
        </div>
      </div>

      <div>
        <h4 className="text-xs font-semibold text-[var(--color-text-muted)] uppercase mb-3">
          Ghost Icon Triggers (Table Row Actions)
        </h4>
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            disabled={args.disabled}
            isLoading={args.isLoading}
            icon={SquarePen}
            aria-label="Edit"
          />
          <Button
            variant="ghost"
            disabled={args.disabled}
            isLoading={args.isLoading}
            icon={Copy}
            aria-label="Duplicate"
          />
          <Button
            variant="ghost"
            destructive
            disabled={args.disabled}
            isLoading={args.isLoading}
            icon={Trash2}
            aria-label="Delete"
          />
          <Button
            variant="ghost"
            disabled={args.disabled}
            isLoading={args.isLoading}
            icon={MoreHorizontal}
            aria-label="More"
          />
        </div>
      </div>
    </div>
  ),
};
