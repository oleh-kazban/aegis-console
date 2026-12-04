/// <reference types="vite/client" />
import { EditorView } from '@codemirror/view';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CodeEditor } from './CodeEditor';

// R-EDT-3 / R-CMP-6 (TD-UI-062): field props through FormField.
// Assumed: the editable content element is the labelled role=textbox and carries aria-invalid,
// aria-describedby and aria-required; `name` renders a hidden input mirroring the document.

const sources = import.meta.glob('./CodeEditor.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const viewOf = (container: HTMLElement): EditorView => {
  const dom = container.querySelector<HTMLElement>('.cm-editor');
  const view = dom ? EditorView.findFromDOM(dom) : null;
  if (!view) throw new Error('EditorView not found');
  return view;
};

describe('CodeEditor field props (R-EDT-3)', () => {
  it('names the textbox with the label', () => {
    render(<CodeEditor id="cfg" label="Server config" value="a" />);
    expect(screen.getByRole('textbox', { name: 'Server config' })).toBeInTheDocument();
  });

  it('exposes the error text through aria-invalid and aria-describedby', () => {
    render(<CodeEditor id="cfg" label="Config" value="a" error="Invalid syntax" />);
    const box = screen.getByRole('textbox', { name: 'Config' });
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(box).toHaveAccessibleDescription('Invalid syntax');
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid syntax');
  });

  it('is not marked invalid without an error', () => {
    render(<CodeEditor id="cfg" label="Config" value="a" />);
    expect(screen.getByRole('textbox', { name: 'Config' })).not.toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('shows the required marker and sets aria-required', () => {
    render(<CodeEditor id="cfg" label="Config" value="a" required />);
    expect(screen.getByText('*')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Config/ })).toHaveAttribute(
      'aria-required',
      'true',
    );
  });

  it('mirrors the document in a hidden input named by `name`', () => {
    const { container, rerender } = render(
      <CodeEditor id="cfg" label="Config" name="config" value="abc" />,
    );
    const hidden = container.querySelector<HTMLInputElement>('input[type="hidden"][name="config"]');
    expect(hidden).toHaveValue('abc');
    rerender(<CodeEditor id="cfg" label="Config" name="config" value="abcd" />);
    expect(container.querySelector('input[type="hidden"][name="config"]')).toHaveValue('abcd');
  });

  it('calls onBlur when focus leaves the editor', async () => {
    const user = userEvent.setup();
    const onBlur = vi.fn();
    render(
      <>
        <CodeEditor id="cfg" label="Config" value="a" onBlur={onBlur} />
        <button type="button">After</button>
      </>,
    );
    await user.click(screen.getByRole('textbox', { name: 'Config' }));
    expect(onBlur).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'After' }));
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('makes a disabled editor read-only', () => {
    const { container } = render(<CodeEditor id="cfg" label="Config" value="a" disabled />);
    expect(viewOf(container).state.readOnly).toBe(true);
  });

  it('still reports the document string through onChange', () => {
    const onChange = vi.fn();
    const { container } = render(
      <CodeEditor id="cfg" label="Config" value="a" onChange={onChange} />,
    );
    const view = viewOf(container);
    fireEvent.focus(view.contentDOM);
    view.dispatch({ changes: { from: 1, insert: 'b' }, userEvent: 'input.type' });
    expect(onChange).toHaveBeenCalledWith('ab');
  });

  it('uses the 2px token focus ring, not ring-1', () => {
    const source = sources['./CodeEditor.tsx'];
    expect(source).not.toMatch(/\bring-1\b/);
    expect(source).toMatch(/focus-ring/);
  });
});

describe('CodeEditor label click', () => {
  it('focuses the editor textbox when the label is clicked', async () => {
    const user = userEvent.setup();
    render(<CodeEditor id="cfg" label="Server config" value="a" />);
    await user.click(screen.getByText('Server config'));
    expect(screen.getByRole('textbox', { name: 'Server config' })).toHaveFocus();
  });
});

describe('CodeEditor disabled (CR-6)', () => {
  it('marks the textbox aria-disabled', () => {
    render(<CodeEditor id="cfg" label="Config" value="a" disabled />);
    expect(screen.getByRole('textbox', { name: 'Config' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});
