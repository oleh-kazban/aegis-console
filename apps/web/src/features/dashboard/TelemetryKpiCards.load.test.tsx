import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerStatus, ServerTelemetrySampleDto } from '@aegis/api-contracts';
import { serverQueryKeys } from '@aegis/web/core';

import { restoreEnglish } from '../../core/i18n/__fixtures__/uk-test-bundle';
import { i18n } from '../../core/i18n/i18n';
import { renderWithQueryClient, serverSummary } from '../maintenance/__fixtures__/servers';

import { TelemetryKpiCards } from './TelemetryKpiCards';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      servers: { ...actual.apiClient.servers, getTelemetry: vi.fn() },
    },
  };
});

const GIB = 1024 ** 3;
const WARNING = 'var(--color-status-warning)';
const DANGER = 'var(--color-status-danger)';
const MUTED = 'var(--color-text-muted)';
const TEAL = 'var(--color-chart-teal)';

type Level = 'Normal' | 'High' | 'Critical';

interface Reading {
  cpu?: number | null;
  /** Used GiB; on the default 100 GiB host it is also the used share in percent. */
  memory?: number;
  totalGib?: number;
  processCpu?: number;
  processGib?: number;
}

const samples = (readings: Reading[]): ServerTelemetrySampleDto[] =>
  readings.map(({ cpu = 40, memory = 40, totalGib = 100, processCpu = 12, processGib = 4 }, i) => ({
    at: new Date(Date.UTC(2026, 11, 12, 10, 0, i * 5)).toISOString(),
    process: { cpuPercent: processCpu, memoryBytes: processGib * GIB },
    host: {
      cpuPercent: cpu,
      memoryTotalBytes: totalGib * GIB,
      memoryUsedBytes: memory * GIB,
      diskFreeBytes: null,
      diskTotalBytes: null,
    },
  }));

const cpuHistory = (...values: (number | null)[]) => samples(values.map(cpu => ({ cpu })));
const memoryHistory = (...values: number[]) => samples(values.map(memory => ({ memory })));

function renderCards(history: ServerTelemetrySampleDto[], status: ServerStatus = 'running') {
  vi.mocked(apiClient.servers.getTelemetry).mockResolvedValue({ samples: history });
  return renderWithQueryClient(<TelemetryKpiCards server={serverSummary({ status })} />);
}

async function findCard(label: string): Promise<HTMLElement> {
  const card = (await screen.findByText(label)).closest<HTMLElement>('[role="group"]');
  if (!card) throw new Error(`no card named ${label}`);
  return card;
}

const strokeOf = (card: HTMLElement) =>
  card.querySelector('svg > path[stroke]')?.getAttribute('stroke');

/** The colour class that applies to an element: its own, or the nearest inherited one. */
const colourOf = (element: HTMLElement) =>
  element.closest('[class*="text-[var(--color-"]')?.className;

function expectLevel(card: HTMLElement, value: string, level: Level) {
  const number = within(card).getByText(value);
  if (level === 'Normal') {
    expect(colourOf(number)).toContain('--color-text-main');
    expect(within(card).queryByText(/High|Critical/)).not.toBeInTheDocument();
    expect(strokeOf(card)).toBe(MUTED);
    return;
  }
  const colour = level === 'High' ? WARNING : DANGER;
  expect(colourOf(number)).toContain(colour);
  expect(colourOf(within(card).getByText(level))).toContain(colour);
  expect(strokeOf(card)).toBe(colour);
}

describe('TelemetryKpiCards load levels', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Each history starts at 0 so that a sparkline is drawn; 0 leaves the level at Normal.
  it.each<[string, number[], Level]>([
    ['AC-1 is Normal at a low share', [0, 40], 'Normal'],
    ['AC-1 is Normal at 72% that never reached High', [0, 72], 'Normal'],
    ['AC-2 is Normal at 74.9', [0, 74.9], 'Normal'],
    ['AC-2 is High at 75', [0, 75], 'High'],
    ['AC-2 is High at 90', [0, 90], 'High'],
    ['AC-3 goes from Normal straight to Critical at 90.1', [0, 90.1], 'Critical'],
    ['AC-3 goes from High to Critical at 90.1', [0, 80, 90.1], 'Critical'],
    ['AC-4 stays High at 74.9', [0, 80, 74.9], 'High'],
    ['AC-4 stays High at 70', [0, 80, 70], 'High'],
    ['AC-4 returns to Normal at 69.9', [0, 80, 69.9], 'Normal'],
    ['AC-4 needs 75 again after a release', [0, 80, 69, 72], 'Normal'],
    ['AC-5 stays Critical at 90', [0, 95, 90], 'Critical'],
    ['AC-5 stays Critical at 85.1', [0, 95, 85.1], 'Critical'],
    ['AC-5 drops to High at 85', [0, 95, 85], 'High'],
    ['AC-5 drops to High at 70', [0, 95, 70], 'High'],
    ['AC-5 drops to Normal at 69.9', [0, 95, 69.9], 'Normal'],
    ['AC-5 does not return to Critical at 87 after High', [0, 95, 80, 87], 'High'],
    ['AC-9 shows a level held only by hysteresis on load', [0, 80, 72], 'High'],
  ])('%s', async (_name, shares, level) => {
    renderCards(memoryHistory(...shares));

    const card = await findCard('Host memory');

    expectLevel(card, (shares.at(-1) ?? 0).toFixed(1), level);
  });

  it.each<[string, (number | null)[], string, Level]>([
    [
      'AC-6 one spike after five quiet samples raises no level',
      [20, 20, 20, 20, 20, 100],
      '100.0',
      'Normal',
    ],
    ['AC-6 six busy samples are Critical', [95, 95, 95, 95, 95, 95], '95.0', 'Critical'],
    ['AC-6 averages the sixth newest sample too', [0, 95, 95, 95, 95, 95], '95.0', 'High'],
    ['AC-6 leaves the seventh newest sample out', [0, 96, 96, 96, 96, 96, 96], '96.0', 'Critical'],
    ['AC-7 does not count null values as zero', [95, null, 95], '95.0', 'Critical'],
    [
      'AC-7 counts the last six samples, nulls included',
      [20, null, null, null, null, null, 95],
      '95.0',
      'Critical',
    ],
  ])('%s', async (_name, values, shown, level) => {
    renderCards(cpuHistory(...values));

    const card = await findCard('Host CPU');

    expectLevel(card, shown, level);
  });

  it('AC-7 colours a single CPU reading before there is a sparkline', async () => {
    renderCards(cpuHistory(95));

    const card = await findCard('Host CPU');

    expect(colourOf(within(card).getByText('95.0'))).toContain(DANGER);
    expect(colourOf(within(card).getByText('Critical'))).toContain(DANGER);
    expect(strokeOf(card)).toBeUndefined();
  });

  it('AC-7 shows "Measuring" with no level when the latest CPU value is null', async () => {
    renderCards(cpuHistory(95, 95, null));

    const card = await findCard('Host CPU');

    expect(colourOf(within(card).getByText('Measuring'))).toContain(MUTED);
    expect(within(card).getByText('—')).toBeInTheDocument();
    expect(within(card).queryByText(/High|Critical/)).not.toBeInTheDocument();
    expect(card.innerHTML).not.toContain('--color-status-');
  });

  it('keeps an empty second line on a Normal Host CPU card, so the number does not move', async () => {
    renderCards(cpuHistory(10, 20));

    const card = await findCard('Host CPU');

    const valueRow = within(card).getByText('20.0').parentElement;
    expect(valueRow?.nextElementSibling?.textContent).toBe('\u00A0');
  });

  it('AC-8 shows the used share in percent with used and total GB below', async () => {
    renderCards(samples([{ memory: 16, totalGib: 32 }]));

    const card = await findCard('Host memory');

    const number = within(card).getByText('50.0');
    expect(number.nextElementSibling?.textContent).toBe('%');
    expect(colourOf(within(card).getByText('16.0 of 32.0 GB'))).toContain(MUTED);
  });

  it.each<[number, string, string, Level]>([
    [28, '87.5', '28.0', 'High'],
    [30, '93.8', '30.0', 'Critical'],
  ])('AC-8 colours only the label at %d of 32 GB', async (memory, share, used, level) => {
    renderCards(
      samples([
        { memory: 0, totalGib: 32 },
        { memory, totalGib: 32 },
      ]),
    );

    const card = await findCard('Host memory');

    expectLevel(card, share, level);
    const rest = within(card).getByText(`· ${used} of 32.0 GB`);
    expect(colourOf(rest)).toContain(MUTED);
    expect(rest.parentElement?.textContent).toBe(`${level} · ${used} of 32.0 GB`);
  });

  it('AC-8 compares the unrounded share: 74.96 shows 75.0 and stays Normal', async () => {
    renderCards(memoryHistory(0, 74.96));

    expectLevel(await findCard('Host memory'), '75.0', 'Normal');
  });

  it('AC-8 keeps the used GB number and stays Normal when the total memory is 0', async () => {
    renderCards(
      samples([
        { memory: 5, totalGib: 0 },
        { memory: 5, totalGib: 0 },
      ]),
    );

    const card = await findCard('Host memory');

    expectLevel(card, '5.0', 'Normal');
    expect(within(card).getByText('5.0').nextElementSibling?.textContent).toBe('GB');
    expect(within(card).getByText('5.0 of 0.0 GB')).toBeInTheDocument();
  });

  it('AC-9 changes colour and label when a new sample crosses a boundary', async () => {
    const queryClient = renderCards(memoryHistory(0, 40));
    const card = await findCard('Host memory');
    expectLevel(card, '40.0', 'Normal');

    act(() => {
      queryClient.setQueryData(serverQueryKeys.telemetry(serverSummary().id), {
        samples: memoryHistory(0, 40, 92),
      });
    });

    await within(card).findByText('Critical');
    expectLevel(await findCard('Host memory'), '92.0', 'Critical');
  });

  it('AC-10 shows no level while loading', () => {
    vi.mocked(apiClient.servers.getTelemetry).mockReturnValue(new Promise(() => undefined));
    renderWithQueryClient(<TelemetryKpiCards server={serverSummary({ status: 'running' })} />);

    expect(screen.getAllByRole('group', { busy: true })).toHaveLength(4);
    expect(screen.queryByText(/High|Critical/)).not.toBeInTheDocument();
  });

  it('AC-10 keeps the host levels while the server is stopped', async () => {
    renderCards(
      samples([
        { cpu: 95, memory: 80 },
        { cpu: 95, memory: 80 },
      ]),
      'stopped',
    );

    expectLevel(await findCard('Host CPU'), '95.0', 'Critical');
    expectLevel(await findCard('Host memory'), '80.0', 'High');
  });

  it('AC-11 leaves the server cards unchanged under heavy load', async () => {
    const heavy = { cpu: 99, memory: 99, processCpu: 99, processGib: 98 };
    renderCards(samples([heavy, heavy]));

    for (const [label, value] of [
      ['Server CPU', '99.0'],
      ['Server memory', '98.0'],
    ]) {
      const card = await findCard(label);
      expect(colourOf(within(card).getByText(value))).toContain('--color-text-main');
      expect(strokeOf(card)).toBe(TEAL);
      expect(card.innerHTML).not.toContain('--color-status-');
      expect(within(card).queryByText(/High|Critical/)).not.toBeInTheDocument();
    }
  });

  describe('in uk-UA', () => {
    afterEach(async () => {
      await restoreEnglish();
    });

    it('AC-12 writes the second memory line in Ukrainian', async () => {
      await i18n.changeLanguage('uk-UA');

      renderCards(samples([{ memory: 16, totalGib: 32 }]));

      expect(await screen.findByText('16.0 з 32.0 ГБ')).toBeInTheDocument();
    });

    it('AC-12 labels the levels "Високе" and "Критичне"', async () => {
      await i18n.changeLanguage('uk-UA');

      renderCards(samples([{ cpu: 80, memory: 95 }]));

      expect(await screen.findByText('Високе')).toBeInTheDocument();
      expect(screen.getByText('Критичне').parentElement?.textContent).toBe(
        'Критичне · 95.0 з 100.0 ГБ',
      );
      expect(screen.queryByText(/High|Critical/)).not.toBeInTheDocument();
    });
  });
});
