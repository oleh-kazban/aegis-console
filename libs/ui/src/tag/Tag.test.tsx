import { createRef } from 'react';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Check, Tag as TagIcon } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { Tag } from './Tag';
import { getTagDotColor } from './tag.utils';

describe('Tag', () => {
  it('renders content with default subtle variant and default color', () => {
    render(<Tag>Chernarus</Tag>);

    const tag = screen.getByText('Chernarus');
    expect(tag).toBeInTheDocument();
    expect(tag.parentElement?.className).toContain('bg-[var(--color-surface-subtle)]');
  });

  it('supports solid and outline variants', () => {
    const { rerender } = render(
      <Tag variant="solid" color="primary">
        Livonia
      </Tag>,
    );
    let badge = screen.getByText('Livonia').parentElement;
    expect(badge?.className).toContain('bg-[var(--color-primary)]');
    expect(badge?.className).toContain('text-[var(--color-primary-fg)]');

    rerender(
      <Tag variant="outline" color="danger">
        Hardcore
      </Tag>,
    );
    badge = screen.getByText('Hardcore').parentElement;
    expect(badge?.className).toContain('border-[var(--color-status-danger)]');
    expect(badge?.className).toContain('bg-transparent');
  });

  it('no longer accepts the neutral variant (R-BLK-5)', () => {
    // @ts-expect-error neutral was removed: the default color already is the neutral look
    render(<Tag variant="neutral">Neutral Tag</Tag>);
    expect(screen.getByText('Neutral Tag')).toBeInTheDocument();
  });

  it('draws info from the info token, never from the primary token (R-BLK-5)', () => {
    render(<Tag color="info">Info Tag</Tag>);
    const badge = screen.getByText('Info Tag').parentElement;
    expect(badge?.className).toContain('bg-[var(--color-status-info-light)]');
    expect(badge?.className).toContain('text-[var(--color-status-info)]');
    expect(badge?.className).not.toContain('--color-primary');
  });

  it('renders pill shape and typography modifiers', () => {
    render(
      <Tag shape="pill" uppercase mono>
        v1.26
      </Tag>,
    );

    const badge = screen.getByText('v1.26').parentElement;
    expect(badge?.className).toContain('rounded-full');
    expect(badge?.className).toContain('uppercase');
    expect(badge?.className).toContain('font-mono');
  });

  it('renders leading and trailing icons as component and ReactNode', () => {
    render(
      <Tag leftIcon={TagIcon} rightIcon={<Check data-testid="check-icon" />}>
        Verified
      </Tag>,
    );

    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByTestId('check-icon')).toBeInTheDocument();
  });

  it('handles remove/dismiss action when onRemove is provided', async () => {
    const user = userEvent.setup();
    const handleRemove = vi.fn();

    render(
      <Tag onRemove={handleRemove} removeAriaLabel="Remove Livonia tag">
        Livonia
      </Tag>,
    );

    const removeButton = screen.getByRole('button', { name: /remove livonia tag/i });
    expect(removeButton).toBeInTheDocument();

    await user.click(removeButton);
    expect(handleRemove).toHaveBeenCalledTimes(1);
  });

  it('disables tag and suppress remove clicks when disabled is true', async () => {
    const user = userEvent.setup();
    const handleRemove = vi.fn();

    render(
      <Tag disabled onRemove={handleRemove}>
        Locked Mod
      </Tag>,
    );

    const removeButton = screen.getByRole('button', { name: /remove locked mod/i });
    expect(removeButton).toBeDisabled();

    await user.click(removeButton);
    expect(handleRemove).not.toHaveBeenCalled();
  });

  it('falls back to "Remove tag" aria-label when children is not a string', () => {
    const handleRemove = vi.fn();

    render(
      <Tag onRemove={handleRemove}>
        <span>Complex Mod</span>
      </Tag>,
    );

    const removeButton = screen.getByRole('button', { name: 'Remove tag' });
    expect(removeButton).toBeInTheDocument();
  });

  it('forwards React 19 ref to root span badge', () => {
    const ref = createRef<HTMLSpanElement>();
    render(<Tag ref={ref}>Ref Badge</Tag>);

    expect(ref.current).toBeInstanceOf(HTMLSpanElement);
  });

  it('maps tag colors to semantic dot color tokens correctly via getTagDotColor', () => {
    expect(getTagDotColor('danger')).toBe('var(--color-status-danger)');
    expect(getTagDotColor('rose')).toBe('var(--color-status-danger)');
    expect(getTagDotColor('warning')).toBe('var(--color-status-warning)');
    expect(getTagDotColor('amber')).toBe('var(--color-status-warning)');
    expect(getTagDotColor('success')).toBe('var(--color-status-success)');
    expect(getTagDotColor('teal')).toBe('var(--color-status-success)');
    expect(getTagDotColor('emerald')).toBe('var(--color-status-success)');
    expect(getTagDotColor('info')).toBe('var(--color-status-info)');
    expect(getTagDotColor('cyan')).toBe('var(--color-status-info)');
    expect(getTagDotColor('sky')).toBe('var(--color-status-info)');
    expect(getTagDotColor('primary')).toBe('var(--color-primary)');
    expect(getTagDotColor('blue')).toBe('var(--color-primary)');
    expect(getTagDotColor('purple')).toBe('var(--color-primary)');
    expect(getTagDotColor('default')).toBe('var(--color-text-muted)');
    expect(getTagDotColor('gray')).toBe('var(--color-text-muted)');
    expect(getTagDotColor(undefined)).toBe('var(--color-text-muted)');
  });
});
