import { createRef } from 'react';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Loader } from './Loader';

describe('Loader', () => {
  it('renders with default spinner variant and accessible screen-reader announcement', () => {
    render(<Loader />);

    const statusContainer = screen.getByRole('status');
    expect(statusContainer).toBeInTheDocument();
    expect(statusContainer).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('Loading...')).toHaveClass('sr-only');
  });

  it('renders visible label with aria-hidden="true" when showLabel is true', () => {
    render(<Loader label="Syncing mods..." showLabel />);

    const labels = screen.getAllByText('Syncing mods...');
    expect(labels).toHaveLength(2); // One sr-only, one visible

    const srOnlyLabel = labels.find(el => el.classList.contains('sr-only'));
    const visibleLabel = labels.find(el => !el.classList.contains('sr-only'));

    expect(srOnlyLabel).toBeInTheDocument();
    expect(srOnlyLabel).not.toHaveAttribute('aria-hidden');

    expect(visibleLabel).toBeInTheDocument();
    expect(visibleLabel).toHaveAttribute('aria-hidden', 'true');
  });

  it('marks spinner SVG with aria-hidden="true"', () => {
    const { container } = render(<Loader variant="spinner" />);
    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders dots and pulse animation variants across sizes', () => {
    const { rerender, container } = render(<Loader variant="dots" size="sm" />);
    expect(container.querySelector('.animate-loader-bounce')).toBeInTheDocument();

    rerender(<Loader variant="pulse" size="lg" />);
    expect(container.querySelector('.animate-loader-pulse')).toBeInTheDocument();
  });

  it('forwards React 19 ref to the root container', () => {
    const ref = createRef<HTMLDivElement>();
    render(<Loader ref={ref} />);

    expect(ref.current).toBeInstanceOf(HTMLDivElement);
  });

  describe('one shared Loader (R-BLK-7)', () => {
    it('announces the label through role="status" when not decorative', () => {
      render(<Loader label="Fetching mods" />);

      expect(screen.getByRole('status')).toHaveTextContent('Fetching mods');
    });

    it('announces nothing when decorative: aria-hidden, no role, no label text', () => {
      const { container } = render(<Loader decorative />);

      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
      expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
      expect(container.firstElementChild).not.toHaveAttribute('role');
      expect(container.firstElementChild).not.toHaveAttribute('aria-label');
    });

    it('renders every variant, decorative or not', () => {
      for (const decorative of [false, true]) {
        const { container, unmount } = render(<Loader variant="spinner" decorative={decorative} />);
        expect(container.querySelector('svg.animate-spin')).toBeInTheDocument();
        unmount();

        const dots = render(<Loader variant="dots" decorative={decorative} />);
        expect(dots.container.querySelector('.animate-loader-bounce')).toBeInTheDocument();
        dots.unmount();

        const pulse = render(<Loader variant="pulse" decorative={decorative} />);
        expect(pulse.container.querySelector('.animate-loader-pulse')).toBeInTheDocument();
        pulse.unmount();
      }
    });

    it('applies className to the root element, also when decorative', () => {
      const { container, rerender } = render(<Loader className="my-loader" />);
      expect(container.firstElementChild).toHaveClass('my-loader');

      rerender(<Loader className="my-loader" decorative />);
      expect(container.firstElementChild).toHaveClass('my-loader');
    });

    it('takes its color from currentColor, with no hardcoded brand color', () => {
      const { container } = render(<Loader />);

      expect(container.innerHTML).not.toContain('--color-primary');
    });

    it('gives each size its own dimensions', () => {
      const classes = (['sm', 'md', 'lg'] as const).map(size => {
        const { container, unmount } = render(<Loader size={size} />);
        const svgClass = container.querySelector('svg')?.getAttribute('class') ?? '';
        unmount();
        return svgClass;
      });

      expect(new Set(classes).size).toBe(3);
    });
  });
});
