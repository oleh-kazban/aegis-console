import { createRef } from 'react';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Terminal } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { Notice } from './Notice';

describe('Notice', () => {
  it('renders title and description content', () => {
    render(<Notice title="Test Notice Title">This is the notice body content.</Notice>);

    expect(screen.getByText('Test Notice Title')).toBeInTheDocument();
    expect(screen.getByText('This is the notice body content.')).toBeInTheDocument();
  });

  it('links aria-labelledby to the heading id when title is present', () => {
    render(<Notice title="Important Update">Notice content</Notice>);

    const notice = screen.getByRole('status');
    const heading = screen.getByRole('heading', { level: 5 });

    expect(heading).toHaveTextContent('Important Update');
    expect(heading.id).toBeTruthy();
    expect(notice).toHaveAttribute('aria-labelledby', heading.id);
  });

  it('omits aria-labelledby when title is absent', () => {
    render(<Notice>Notice content without title</Notice>);

    const notice = screen.getByRole('status');
    expect(notice).not.toHaveAttribute('aria-labelledby');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('assigns role="status" to info, success and warning variants', () => {
    const { rerender } = render(<Notice variant="info">Info message</Notice>);
    expect(screen.getByRole('status')).toBeInTheDocument();

    rerender(<Notice variant="success">Success message</Notice>);
    expect(screen.getByRole('status')).toBeInTheDocument();

    rerender(<Notice variant="warning">Warning message</Notice>);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('assigns role="alert" to the danger variant only', () => {
    render(<Notice variant="danger">Danger message</Notice>);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('sets no aria-live attribute: the role alone decides how it is announced (R-BLK-6)', () => {
    const { rerender } = render(<Notice variant="danger">Danger message</Notice>);
    expect(screen.getByRole('alert')).not.toHaveAttribute('aria-live');

    for (const variant of ['info', 'success', 'warning'] as const) {
      rerender(<Notice variant={variant}>Message</Notice>);
      expect(screen.getByRole('status'), variant).not.toHaveAttribute('aria-live');
    }
  });

  it('rejects the removed error variant (R-BLK-6)', () => {
    // @ts-expect-error danger is the only name for the severe variant
    render(<Notice variant="error">Old name</Notice>);
    expect(screen.getByText('Old name')).toBeInTheDocument();
  });

  it('uses the info token for the info variant, not the primary token (R-BLK-5)', () => {
    render(<Notice variant="info">Info body</Notice>);
    const notice = screen.getByRole('status');
    expect(notice.className).toContain('--color-status-info');
    expect(notice.className).not.toContain('--color-primary');
    const icon = notice.querySelector('svg')?.parentElement;
    expect(icon?.className).toContain('--color-status-info');
    expect(icon?.className).not.toContain('--color-primary');
  });

  it('keeps the title an h5 by default and renders the heading level from titleAs (R-BLK-6)', () => {
    const { rerender } = render(<Notice title="Default heading">Body</Notice>);
    expect(screen.getByRole('heading', { level: 5 })).toHaveTextContent('Default heading');

    rerender(
      <Notice title="Chosen heading" titleAs="h2">
        Body
      </Notice>,
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Chosen heading');
    expect(screen.getByRole('status')).toHaveAttribute(
      'aria-labelledby',
      screen.getByRole('heading', { level: 2 }).id,
    );
  });

  it('allows overriding role via prop', () => {
    render(
      <Notice variant="danger" role="region">
        Custom role message
      </Notice>,
    );
    expect(screen.getByRole('region')).toBeInTheDocument();
  });

  it('renders custom icon when provided as component or element', () => {
    const { container, rerender } = render(<Notice icon={Terminal}>Terminal notice</Notice>);
    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();

    rerender(
      <Notice icon={<span data-testid="custom-elem-icon">ICON</span>}>Element notice</Notice>,
    );
    expect(screen.getByTestId('custom-elem-icon')).toBeInTheDocument();
  });

  it('hides icon when icon={false}', () => {
    const { container } = render(<Notice icon={false}>No icon notice</Notice>);
    expect(container.querySelector('svg')).toBeNull();
  });

  it('renders action slot', () => {
    render(<Notice action={<button type="button">Retry Action</button>}>Action notice</Notice>);

    expect(screen.getByRole('button', { name: 'Retry Action' })).toBeInTheDocument();
  });

  it('does not render dismiss button when onClose is absent', () => {
    render(<Notice>Non-dismissible notice</Notice>);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders dismiss button and triggers onClose on click', async () => {
    const user = userEvent.setup();
    const handleClose = vi.fn();

    render(
      <Notice onClose={handleClose} closeLabel="Close this alert">
        Dismissible notice
      </Notice>,
    );

    const closeBtn = screen.getByRole('button', { name: 'Close this alert' });
    expect(closeBtn).toBeInTheDocument();

    await user.click(closeBtn);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('forwards ref to root container div', () => {
    const ref = createRef<HTMLDivElement>();
    render(<Notice ref={ref}>Ref notice</Notice>);

    expect(ref.current).toBeInstanceOf(HTMLDivElement);
    expect(ref.current).toHaveAttribute('role', 'status');
  });

  it('lets long unbroken text (e.g. a file path) wrap inside the notice', () => {
    const path = 'servers/dayz/profiles/'.repeat(12) + 'DayZServer_x64.exe';
    render(<Notice title="Failed">{path}</Notice>);
    expect(screen.getByText(path).parentElement).toHaveClass('[overflow-wrap:anywhere]');
  });
});
