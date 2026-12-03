import { useState } from 'react';

import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '@aegis/api-client';

import { useEditableForm } from './useEditableForm';

interface Values extends Record<string, unknown> {
  name: string;
  port: number;
}

const validate = (v: Values) => ({
  ...(v.name.trim() ? {} : { name: 'Name is required.' }),
  ...(v.port >= 1024 ? {} : { port: 'Port must be at least 1024.' }),
});
const toPayload = (v: Values) => ({ name: v.name.trim(), port: v.port });

function conflict(field: string, message: string) {
  return new ApiError('Conflict', 409, {
    statusCode: 409,
    error: 'Conflict',
    errorCode: 'SERVER_NAME_CONFLICT',
    message,
    fieldErrors: { [field]: { code: 'X_UNKNOWN', message } },
  });
}

function TestForm({
  baseline,
  onValid,
  isPending = false,
}: {
  baseline: Values | null;
  onValid: () => void;
  isPending?: boolean;
}) {
  const [values, setValues] = useState<Values>(baseline ?? { name: '', port: 0 });
  const { registerForm, errors, hasChanges, handleSubmit, reportServerErrors, markSaved } =
    useEditableForm({ values, baseline, toPayload, validate, isPending });
  return (
    <form ref={registerForm} onSubmit={e => handleSubmit(e, onValid)}>
      <input
        aria-label="name"
        aria-invalid={Boolean(errors.name) || undefined}
        value={values.name}
        onChange={e => setValues(v => ({ ...v, name: e.target.value }))}
      />
      {errors.name && <span>{errors.name}</span>}
      <input
        aria-label="port"
        type="number"
        aria-invalid={Boolean(errors.port) || undefined}
        value={values.port}
        onChange={e => setValues(v => ({ ...v, port: Number(e.target.value) }))}
      />
      {errors.port && <span>{errors.port}</span>}
      <output data-testid="has-changes">{String(hasChanges)}</output>
      <button type="button" onClick={() => reportServerErrors(conflict('name', 'Taken.'))}>
        server-error
      </button>
      <button type="button" onClick={markSaved}>
        mark-saved
      </button>
      <button type="submit">save</button>
    </form>
  );
}

const saved: Values = { name: 'Alpha', port: 2302 };

describe('useEditableForm', () => {
  it('derives hasChanges from the normalised payload: edit, whitespace-only and revert', () => {
    render(<TestForm baseline={saved} onValid={vi.fn()} />);
    const name = screen.getByLabelText('name');
    expect(screen.getByTestId('has-changes')).toHaveTextContent('false');

    fireEvent.change(name, { target: { value: 'Beta' } });
    expect(screen.getByTestId('has-changes')).toHaveTextContent('true');

    fireEvent.change(name, { target: { value: '  Alpha  ' } });
    expect(screen.getByTestId('has-changes')).toHaveTextContent('false');
  });

  it('moves the baseline when the saved values change and treats create forms as always changed', () => {
    const { result, rerender } = renderHook(
      ({ baseline }: { baseline: Values | null }) =>
        useEditableForm({ values: saved, baseline, validate, isPending: false }),
      { initialProps: { baseline: { ...saved, port: 9999 } as Values | null } },
    );
    expect(result.current.hasChanges).toBe(true);
    rerender({ baseline: saved });
    expect(result.current.hasChanges).toBe(false);
    rerender({ baseline: null });
    expect(result.current.hasChanges).toBe(true);
  });

  it('reports unsaved edits (DSM-00138): update forms follow hasChanges, create forms compare to their opening values', () => {
    const { result: update, rerender: rerenderUpdate } = renderHook(
      ({ values }: { values: Values }) =>
        useEditableForm({ values, baseline: saved, toPayload, validate, isPending: false }),
      { initialProps: { values: saved } },
    );
    expect(update.current.isDirty).toBe(false);
    rerenderUpdate({ values: { ...saved, port: 2400 } });
    expect(update.current.isDirty).toBe(true);
    rerenderUpdate({ values: { ...saved, name: ' Alpha ' } });
    expect(update.current.isDirty).toBe(false);

    const opening: Values = { name: '', port: 2302 };
    const { result: create, rerender: rerenderCreate } = renderHook(
      ({ values }: { values: Values }) =>
        useEditableForm({ values, baseline: null, toPayload, validate, isPending: false }),
      { initialProps: { values: opening } },
    );
    expect(create.current.hasChanges).toBe(true);
    expect(create.current.isDirty).toBe(false);
    rerenderCreate({ values: { ...opening, name: 'New server' } });
    expect(create.current.isDirty).toBe(true);
    rerenderCreate({ values: { ...opening, name: '   ' } });
    expect(create.current.isDirty).toBe(false);
  });

  it('ignores submits while unchanged (including Enter) or pending', () => {
    const onValid = vi.fn();
    const { rerender } = render(<TestForm baseline={saved} onValid={onValid} />);
    fireEvent.submit(screen.getByLabelText('name'));
    expect(onValid).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Beta' } });
    rerender(<TestForm baseline={saved} onValid={onValid} isPending />);
    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(onValid).not.toHaveBeenCalled();
  });

  it('shows no client errors before the first submit, then validates on submit and focuses the first invalid field', () => {
    const onValid = vi.fn();
    render(<TestForm baseline={null} onValid={onValid} />);
    expect(screen.queryByText('Name is required.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(onValid).not.toHaveBeenCalled();
    expect(screen.getByText('Name is required.')).toBeInTheDocument();
    expect(screen.getByText('Port must be at least 1024.')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText('name'));
  });

  it('re-validates live after a failed submit and submits once valid', () => {
    const onValid = vi.fn();
    render(<TestForm baseline={null} onValid={onValid} />);
    fireEvent.click(screen.getByRole('button', { name: 'save' }));

    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Gamma' } });
    expect(screen.queryByText('Name is required.')).not.toBeInTheDocument();
    expect(screen.getByText('Port must be at least 1024.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('port'), { target: { value: '2302' } });
    expect(screen.queryByText('Port must be at least 1024.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(onValid).toHaveBeenCalledTimes(1);
  });

  it('shows a server error only while the field holds the rejected value, focuses it, and clears on markSaved', () => {
    render(<TestForm baseline={saved} onValid={vi.fn()} />);
    const name = screen.getByLabelText('name');
    fireEvent.change(name, { target: { value: 'Taken' } });
    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'server-error' }));
    });
    expect(screen.getByText('Taken.')).toBeInTheDocument();
    expect(document.activeElement).toBe(name);

    fireEvent.change(name, { target: { value: 'Takenx' } });
    expect(screen.queryByText('Taken.')).not.toBeInTheDocument();
    fireEvent.change(name, { target: { value: 'Taken' } });
    expect(screen.getByText('Taken.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'mark-saved' }));
    expect(screen.queryByText('Taken.')).not.toBeInTheDocument();
  });

  it('clears selected server errors and accepts the values sent with a non-submit request', () => {
    const { result } = renderHook(() =>
      useEditableForm({ values: saved, baseline: saved, validate, isPending: false }),
    );
    act(() => {
      result.current.reportServerErrors(conflict('name', 'Bad name.'), saved);
    });
    expect(result.current.errors.name).toBe('Bad name.');
    act(() => {
      result.current.clearServerErrors(['port']);
    });
    expect(result.current.errors.name).toBe('Bad name.');
    act(() => {
      result.current.clearServerErrors(['name']);
    });
    expect(result.current.errors.name).toBeUndefined();
  });
});

function apiFailure(status: number, extra: Record<string, unknown> = {}) {
  return new ApiError(`Failure ${status}`, status, {
    statusCode: status,
    error: 'Error',
    errorCode: 'SOMETHING',
    message: `Failure ${status}`,
    ...extra,
  });
}

describe('useEditableForm reportServerErrors result (D4, R-NTF-7, R-NTF-8)', () => {
  function report(err: unknown): boolean {
    const { result } = renderHook(() =>
      useEditableForm({ values: saved, baseline: saved, validate, isPending: false }),
    );
    let shown: unknown;
    act(() => {
      shown = result.current.reportServerErrors(err);
    });
    return shown as boolean;
  }

  const withFieldErrors = {
    fieldErrors: { name: { code: 'X_UNKNOWN', message: 'Bad name.' } },
  };

  it.each([
    ['a 400 with fieldErrors', apiFailure(400, withFieldErrors)],
    ['a 409 with fieldErrors', apiFailure(409, withFieldErrors)],
  ])('returns true for %s', (_label, err) => {
    expect(report(err)).toBe(true);
  });

  it.each([
    ['a non-API error', new Error('Network error')],
    ['null', null],
    ['a 400 without fieldErrors', apiFailure(400)],
    ['a 400 with empty fieldErrors', apiFailure(400, { fieldErrors: {} })],
    ['a 401', apiFailure(401)],
    ['a 403', apiFailure(403)],
    ['a 404', apiFailure(404)],
    ['a 429', apiFailure(429)],
    ['a 500', apiFailure(500)],
    ['a lost connection', new ApiError('x', 0, undefined, 'network')],
  ])('returns false for %s', (_label, err) => {
    expect(report(err)).toBe(false);
  });

  it('returns false when the field errors name only fields this form does not have (UT-1)', () => {
    const { result } = renderHook(() =>
      useEditableForm({ values: saved, baseline: saved, validate, isPending: false }),
    );
    let shown: unknown;
    act(() => {
      shown = result.current.reportServerErrors(
        apiFailure(409, { fieldErrors: { queryPort: { code: 'X_UNKNOWN', message: 'Taken.' } } }),
      );
    });
    expect(shown).toBe(false);
  });

  it('returns false and shows nothing when the error carries no field errors', () => {
    const { result } = renderHook(() =>
      useEditableForm({ values: saved, baseline: saved, validate, isPending: false }),
    );
    act(() => {
      result.current.reportServerErrors(apiFailure(500));
    });
    expect(result.current.errors).toEqual({});
  });
});

describe('useEditableForm focus after a rejected save (R-NTF-9)', () => {
  function rejectBoth() {
    return new ApiError('Conflict', 409, {
      statusCode: 409,
      error: 'Conflict',
      errorCode: 'SERVER_NAME_CONFLICT',
      message: 'Conflict',
      fieldErrors: {
        port: { code: 'X_UNKNOWN', message: 'Port taken.' },
        name: { code: 'X_UNKNOWN', message: 'Name taken.' },
      },
    });
  }

  function Harness({ err }: { err: unknown }) {
    const [values, setValues] = useState<Values>(saved);
    const { registerForm, errors, handleSubmit, reportServerErrors } = useEditableForm({
      values,
      baseline: saved,
      toPayload,
      validate,
      isPending: false,
    });
    return (
      <form ref={registerForm} onSubmit={e => handleSubmit(e, () => reportServerErrors(err))}>
        <input
          aria-label="name"
          aria-invalid={Boolean(errors.name) || undefined}
          value={values.name}
          onChange={e => setValues(v => ({ ...v, name: e.target.value }))}
        />
        <input
          aria-label="port"
          type="number"
          aria-invalid={Boolean(errors.port) || undefined}
          value={values.port}
          onChange={e => setValues(v => ({ ...v, port: Number(e.target.value) }))}
        />
        <button type="submit">save</button>
      </form>
    );
  }

  it('focuses the first invalid field in the form when the server rejects several', () => {
    render(<Harness err={rejectBoth()} />);
    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Taken' } });
    fireEvent.change(screen.getByLabelText('port'), { target: { value: '3000' } });
    screen.getByRole('button', { name: 'save' }).focus();

    fireEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(screen.getByLabelText('name')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('port')).toHaveAttribute('aria-invalid', 'true');
    expect(document.activeElement).toBe(screen.getByLabelText('name'));
  });

  it('does not move focus when the rejection has no field errors', () => {
    render(<Harness err={apiFailure(500)} />);
    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Taken' } });
    const save = screen.getByRole('button', { name: 'save' });
    save.focus();

    fireEvent.click(save);

    expect(document.activeElement).toBe(save);
  });
});
