import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

/**
 * Runs `occurrencesAround` in a child Node process: `TZ` cannot be changed inside a Vitest worker
 * thread, and the host zone of a CI runner has no daylight saving.
 */
function occurrencesInKyiv(nowIso: string, timeOfDay: string): string[] {
  const script = `
    import { occurrencesAround } from ${JSON.stringify(new URL('./restart-occurrence.ts', import.meta.url).href)};
    const times = occurrencesAround(Date.parse('${nowIso}'), '${timeOfDay}');
    console.log(JSON.stringify(times.map(time => new Date(time).toISOString())));
  `;
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TZ: 'Europe/Kyiv' },
    encoding: 'utf8',
  });
  return JSON.parse(output) as string[];
}

describe('occurrencesAround across daylight saving (DSM-00241)', () => {
  it('runs a time skipped in spring once, an hour later on the wall clock', () => {
    // 2026-03-29: Kyiv jumps from 03:00 to 04:00.
    expect(occurrencesInKyiv('2026-03-29T09:00:00Z', '03:30')).toEqual([
      '2026-03-28T01:30:00.000Z',
      '2026-03-29T01:30:00.000Z',
      '2026-03-30T00:30:00.000Z',
      '2026-03-31T00:30:00.000Z',
    ]);
  });

  it('runs a time repeated in autumn only once, at its first pass', () => {
    // 2026-10-25: Kyiv goes back from 04:00 to 03:00.
    expect(occurrencesInKyiv('2026-10-25T09:00:00Z', '03:30')).toEqual([
      '2026-10-24T00:30:00.000Z',
      '2026-10-25T00:30:00.000Z',
      '2026-10-26T01:30:00.000Z',
      '2026-10-27T01:30:00.000Z',
    ]);
  });
});
