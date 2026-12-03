import { type ReactNode, useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from '../button';

import { Modal } from './Modal';
import type { ModalProps } from './Modal.types';

const meta: Meta<typeof Modal> = {
  title: 'Overlays/Modal',
  component: Modal,
  parameters: { layout: 'centered' },
};

export default meta;
type Story = StoryObj<typeof Modal>;

function ModalDemo({
  children,
  footer,
  ...props
}: Partial<Omit<ModalProps, 'footer'>> & { footer?: (close: () => void) => ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);

  return (
    <>
      <Button variant="primary" onClick={() => setIsOpen(true)}>
        Open modal
      </Button>
      {isOpen && (
        <Modal
          title="Edit mod"
          description="Change how this mod loads on the server."
          onClose={close}
          footer={footer?.(close)}
          {...props}
        >
          {children ?? <p className="text-xs text-[var(--color-text-secondary)]">Modal body.</p>}
        </Modal>
      )}
    </>
  );
}

export const Default: Story = { render: () => <ModalDemo /> };

export const Sizes: Story = {
  render: () => (
    <div className="flex gap-3">
      <ModalDemo size="sm" title="Small" />
      <ModalDemo size="md" title="Medium" />
      <ModalDemo size="lg" title="Large" />
    </div>
  ),
};

export const WithFooter: Story = {
  render: () => (
    <ModalDemo
      footer={close => (
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" onClick={close}>
            Save
          </Button>
        </>
      )}
    />
  ),
};

export const Busy: Story = {
  render: () => (
    <ModalDemo
      isBusy
      footer={() => (
        <Button variant="primary" isLoading>
          Saving
        </Button>
      )}
    >
      <p className="text-xs text-[var(--color-text-secondary)]">
        Close button, Escape and the backdrop are locked while busy.
      </p>
    </ModalDemo>
  ),
};

export const LongScrollingBody: Story = {
  render: () => (
    <ModalDemo
      footer={close => (
        <Button variant="primary" onClick={close}>
          Done
        </Button>
      )}
    >
      <div className="space-y-3 text-xs text-[var(--color-text-secondary)]">
        {Array.from({ length: 40 }, (_, index) => (
          <p key={index}>
            Line {index + 1} of a long body. Only the body scrolls; header and footer stay.
          </p>
        ))}
      </div>
    </ModalDemo>
  ),
};
