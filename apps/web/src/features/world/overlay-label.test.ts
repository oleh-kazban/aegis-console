import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import { i18n } from '@aegis/web/core/i18n';

import { overlayLabel } from './overlay-label';

const t = i18n.t.bind(i18n) as TFunction;

describe('overlayLabel', () => {
  it('returns the label when there is no key', () => {
    expect(overlayLabel(t, { label: 'Custom Zone' })).toBe('Custom Zone');
  });

  it('returns the translation with the label index as {{n}}', () => {
    expect(overlayLabel(t, { label: 'x', labelKey: 'aiPatrolN', labelIndex: 3 })).toBe(
      'AI Patrol #3',
    );
  });

  it('returns the translation of a key without an index', () => {
    expect(overlayLabel(t, { label: 'x', labelKey: 'safeZones' })).toBe('Safe Zones');
  });

  it('falls back to the label, not the raw key, for an unknown key', () => {
    expect(overlayLabel(t, { label: 'Server Label', labelKey: 'doesNotExist' })).toBe(
      'Server Label',
    );
  });
});
