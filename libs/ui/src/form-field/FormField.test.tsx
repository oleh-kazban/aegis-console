import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FormField, getFieldDescribedBy } from './FormField';

// Contract assumed for FormField (R-BLK-2):
// - `id` is the id of the control; the label gets htmlFor={id}.
// - hint element id is `${id}-hint`, error element id is `${id}-error` (role="alert").
// - the error replaces the hint when both are set (as Select does today).
// - getFieldDescribedBy({ id, hint, error, describedBy }), exported from FormField.tsx, returns
//   the ids a control sets in aria-describedby: describedBy first, then the error id, or the hint
//   id when there is no error; undefined when nothing applies.
// - children render between the label and the hint/error. The caller renders the control.

describe('FormField', () => {
  it('links the label to the control by id', () => {
    render(
      <FormField id="name" label="Server name">
        <input id="name" />
      </FormField>,
    );
    expect(screen.getByLabelText('Server name')).toHaveAttribute('id', 'name');
  });

  it('renders exactly one label element', () => {
    const { container } = render(
      <FormField id="name" label="Server name">
        <input id="name" />
      </FormField>,
    );
    expect(container.querySelectorAll('label')).toHaveLength(1);
  });

  it('renders no label when label is omitted', () => {
    const { container } = render(
      <FormField id="name">
        <input id="name" aria-label="x" />
      </FormField>,
    );
    expect(container.querySelector('label')).toBeNull();
  });

  it('uses the form-label token class on the label', () => {
    render(
      <FormField id="name" label="Server name">
        <input id="name" />
      </FormField>,
    );
    expect(screen.getByText('Server name').closest('label')).toHaveClass('text-form-label');
  });

  it('hides the required asterisk from assistive tech while the label stays matchable', () => {
    const { container } = render(
      <FormField id="name" label="Server name" required>
        <input id="name" />
      </FormField>,
    );
    expect(container.querySelector('label [aria-hidden="true"]')).toHaveTextContent('*');
    expect(screen.getByLabelText(/Server name/)).toBeInTheDocument();
  });

  it('renders the hint with id `${id}-hint`, the form-hint token and the secondary color', () => {
    render(
      <FormField id="name" hint="Shown in the browser list">
        <input id="name" aria-label="x" />
      </FormField>,
    );
    const hint = screen.getByText('Shown in the browser list');
    expect(hint).toHaveAttribute('id', 'name-hint');
    expect(hint).toHaveClass('text-form-hint');
    expect(hint.className).toContain('--color-text-secondary');
  });

  it('renders the error as an alert with id `${id}-error` in the danger color', () => {
    render(
      <FormField id="name" error="Name is required">
        <input id="name" aria-label="x" />
      </FormField>,
    );
    const error = screen.getByRole('alert');
    expect(error).toHaveTextContent('Name is required');
    expect(error).toHaveAttribute('id', 'name-error');
    expect(error).toHaveClass('text-form-hint');
    expect(error.className).toContain('--color-status-danger');
  });

  it('shows the error instead of the hint when both are set', () => {
    render(
      <FormField id="name" hint="Some hint" error="Some error">
        <input id="name" aria-label="x" />
      </FormField>,
    );
    expect(screen.getByText('Some error')).toBeInTheDocument();
    expect(screen.queryByText('Some hint')).not.toBeInTheDocument();
  });

  it('renders no alert when the error is empty', () => {
    render(
      <FormField id="name" hint="" error="">
        <input id="name" aria-label="x" />
      </FormField>,
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders children between the label and the message', () => {
    const { container } = render(
      <FormField id="name" label="L" error="E">
        <input id="name" />
      </FormField>,
    );
    const order = Array.from(container.querySelectorAll('label, input, [role="alert"]')).map(
      e => e.tagName,
    );
    expect(order).toEqual(['LABEL', 'INPUT', 'P']);
  });

  it('puts containerClassName on the outer wrapper', () => {
    const { container } = render(
      <FormField id="name" label="L" containerClassName="col-span-2">
        <input id="name" />
      </FormField>,
    );
    expect(container.firstChild).toHaveClass('col-span-2');
  });
});

describe('getFieldDescribedBy', () => {
  it('returns the error id when there is an error', () => {
    expect(getFieldDescribedBy({ id: 'f', error: 'bad' })).toBe('f-error');
  });

  it('returns the hint id when there is only a hint', () => {
    expect(getFieldDescribedBy({ id: 'f', hint: 'help' })).toBe('f-hint');
  });

  it('returns only the error id when both hint and error are set', () => {
    expect(getFieldDescribedBy({ id: 'f', hint: 'help', error: 'bad' })).toBe('f-error');
  });

  it('prefixes the caller describedBy ids', () => {
    expect(getFieldDescribedBy({ id: 'f', error: 'bad', describedBy: 'ext' })).toBe('ext f-error');
  });

  it('returns undefined when nothing applies', () => {
    expect(getFieldDescribedBy({ id: 'f' })).toBeUndefined();
  });

  it('returns only the caller ids when there is no hint or error', () => {
    expect(getFieldDescribedBy({ id: 'f', describedBy: 'ext' })).toBe('ext');
  });
});
