import { createRef } from 'react';

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Modal } from '../modal';

import { PopupSurface } from './PopupSurface';

describe('PopupSurface', () => {
  it('renders children', () => {
    render(<PopupSurface>content</PopupSurface>);
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('applies the dropdown shadow token and the popup z-index token', () => {
    render(<PopupSurface role="listbox">x</PopupSurface>);
    const el = screen.getByRole('listbox');
    expect(el.className).toContain('shadow-[var(--shadow-dropdown)]');
    expect(el.className).toContain('z-[var(--z-popup)]');
  });

  it('forwards role and extra className', () => {
    render(
      <PopupSurface role="dialog" className="w-64">
        x
      </PopupSurface>,
    );
    expect(screen.getByRole('dialog')).toHaveClass('w-64');
  });

  it('forwards the ref to the container element', () => {
    const ref = createRef<HTMLDivElement>();
    render(<PopupSurface ref={ref}>x</PopupSurface>);
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
    expect(ref.current).toHaveTextContent('x');
  });

  it('forwards native attributes such as id and style', () => {
    render(
      <PopupSurface id="pop" role="listbox" style={{ top: 4 }}>
        x
      </PopupSurface>,
    );
    const el = screen.getByRole('listbox');
    expect(el).toHaveAttribute('id', 'pop');
    expect(el).toHaveStyle({ top: '4px' });
  });

  describe('overlay host (R-TOP-1)', () => {
    it('renders through a portal into document.body when no modal is open', () => {
      const { container } = render(<PopupSurface role="listbox">x</PopupSurface>);
      const el = screen.getByRole('listbox');
      expect(el.parentElement).toBe(document.body);
      expect(container).not.toContainElement(el);
    });

    it('renders inside the topmost open Modal dialog, even from outside its React tree', () => {
      render(
        <>
          <Modal title="Host" onClose={vi.fn()} />
          <PopupSurface role="listbox">x</PopupSurface>
        </>,
      );
      const dialog = document.querySelector('dialog');
      expect(dialog).toContainElement(screen.getByRole('listbox'));
    });

    it('moves back to document.body when the Modal unmounts', () => {
      const { rerender } = render(
        <>
          <Modal title="Host" onClose={vi.fn()} />
          <PopupSurface role="listbox">x</PopupSurface>
        </>,
      );
      rerender(<PopupSurface role="listbox">x</PopupSurface>);
      expect(screen.getByRole('listbox').parentElement).toBe(document.body);
    });
  });
});
