// @vitest-environment jsdom
import i18n from 'i18next';
import { describe, expect, it } from 'vitest';

import { overlayLabel } from './overlay-label';

import '@aegis/module-api/web/testing';

const t = i18n.getFixedT(null, 'world');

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
