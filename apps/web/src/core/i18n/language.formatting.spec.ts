import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { formatRuntime } from '../../features/maintenance/maintenance.utils';
import { formatModTimestamp } from '../../features/mods/mods.columns';
import { formatConfigTimestamp } from '../../features/server-settings/components/server-config/server-config.utils';
import { describeServerExit } from '../server-status/server-status';

import { i18n } from './index';

// R-LNG-7 (docs-internal/product/translations.md): dates and times follow the language in use.
// The Ukrainian output differs from English (day.month.year, 24h), so it shows the locale passed.

const ISO = '2026-11-17T15:04:05.000Z';
const at = new Date(ISO);

beforeEach(async () => {
  await i18n.changeLanguage('uk-UA');
});

afterEach(async () => {
  await i18n.changeLanguage('en-US');
});

describe('dates in the language in use (R-LNG-7)', () => {
  it('formats the process start time of formatRuntime', () => {
    expect(formatRuntime({ pid: 4242, startedAt: ISO })).toContain(at.toLocaleString('uk-UA'));
  });

  it('formats the serverDZ.cfg timestamp', () => {
    expect(formatConfigTimestamp(ISO)).toBe(at.toLocaleString('uk-UA'));
  });

  it('formats the time of the last server exit', () => {
    const { description } = describeServerExit({
      reason: 'crashed',
      exitCode: 1,
      signal: null,
      at: ISO,
    });

    expect(description).toContain(at.toLocaleString('uk-UA'));
  });

  it('formats mod timestamps with the language picked after the module loaded', () => {
    const expected = new Intl.DateTimeFormat('uk-UA', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(at);

    expect(formatModTimestamp(ISO)).toBe(expected);
  });

  it('follows the language back to English', async () => {
    await i18n.changeLanguage('en-US');

    expect(formatConfigTimestamp(ISO)).toBe(at.toLocaleString('en-US'));
  });
});
