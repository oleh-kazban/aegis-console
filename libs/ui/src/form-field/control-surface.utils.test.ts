import { describe, expect, it } from 'vitest';

import { controlSurfaceClasses } from './control-surface.utils';

describe('controlSurfaceClasses', () => {
  it('uses the default border and no danger color by default', () => {
    const cls = controlSurfaceClasses({});
    expect(cls).toContain('border-[var(--color-border)]');
    expect(cls).not.toContain('--color-status-danger');
  });

  it('uses the danger border when error is set', () => {
    const cls = controlSurfaceClasses({ error: true });
    expect(cls).toContain('border-[var(--color-status-danger)]');
    expect(cls).not.toContain('border-[var(--color-border)]');
  });

  it('adds the disabled treatment only when disabled', () => {
    const disabled = controlSurfaceClasses({ disabled: true });
    expect(disabled).toContain('opacity-50');
    expect(disabled).toContain('cursor-not-allowed');
    expect(controlSurfaceClasses({})).not.toContain('opacity-50');
  });

  it('uses focus-within:focus-ring when focusWithin is true', () => {
    const cls = controlSurfaceClasses({ focusWithin: true });
    expect(cls).toContain('focus-within:focus-ring');
    expect(cls).not.toContain('focus-visible:focus-ring');
  });

  it('uses focus-visible:focus-ring when focusWithin is false or omitted', () => {
    expect(controlSurfaceClasses({ focusWithin: false })).toContain('focus-visible:focus-ring');
    expect(controlSurfaceClasses({})).toContain('focus-visible:focus-ring');
    expect(controlSurfaceClasses({})).not.toContain('focus-within:focus-ring');
  });

  it('keeps the ring in the error state', () => {
    expect(controlSurfaceClasses({ error: true, focusWithin: true })).toContain(
      'focus-within:focus-ring',
    );
  });

  it('is pure: equal input gives equal output', () => {
    expect(controlSurfaceClasses({ error: true })).toBe(controlSurfaceClasses({ error: true }));
  });
});
