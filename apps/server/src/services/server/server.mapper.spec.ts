import { describe, expect, it, vi } from 'vitest';

import { EMPTY_LAUNCH_OPTIONS } from '@aegis/api-contracts';
import type { Server } from '@aegis/database';

import { toServerDetailDto, toServerSummaryDto } from './server.mapper';

const row: Server = {
  id: '11111111-1111-4111-a111-111111111111',
  name: 'DayZ Livonia',
  description: null,
  status: 'stopped',
  installPath: '/srv/dayz',
  profilePath: 'profiles',
  missionPath: 'mpmissions/dayzOffline.enoch',
  gamePort: 2302,
  queryPort: 27016,
  rconPort: 2310,
  rconIp: '127.0.0.1',
  publicAddress: null,
  playerMessageLanguage: 'en-US',
  playerWarningMinutes: [30, 20, 15, 10, 5, 4, 3, 2],
  maxPlayers: 60,
  rconPassword: null,
  rconPasswordEncrypted: null,
  launchOptions: EMPTY_LAUNCH_OPTIONS,
  processPid: null,
  processStartToken: null,
  processStartedAt: null,
  lastExitReason: null,
  lastExitCode: null,
  lastExitSignal: null,
  lastExitAt: null,
  pendingStopAt: null,
  pendingStopRequestedAt: null,
  restartRequested: false,
  autoRestart: false,
  startWithAegis: false,
  autoStarted: false,
  autoRestartTimes: [],
  autoRestartDueAt: null,
  autoStartProblem: null,
  isDefault: true,
  createdAt: new Date('2026-11-01T12:00:00.000Z'),
  updatedAt: new Date('2026-11-02T15:30:00.000Z'),
};

describe('server mapper wire JSON (R-DATE-3)', () => {
  it('writes the summary row dates as the same ISO strings', () => {
    expect(JSON.stringify(toServerSummaryDto(row))).toBe(
      JSON.stringify({
        id: row.id,
        name: 'DayZ Livonia',
        description: null,
        status: 'stopped',
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
        isDefault: true,
        lastExit: null,
        autoStartProblem: null,
        createdAt: '2026-11-01T12:00:00.000Z',
        updatedAt: '2026-11-02T15:30:00.000Z',
      }),
    );
  });

  it('writes the detail row dates as the same ISO strings', () => {
    const dto = toServerDetailDto(row);

    expect(JSON.parse(JSON.stringify(dto))).toMatchObject({
      createdAt: '2026-11-01T12:00:00.000Z',
      updatedAt: '2026-11-02T15:30:00.000Z',
    });
  });
});

describe('server mapper host time zone', () => {
  it("sends the time zone of the server process's computer with the detail", () => {
    const options = Intl.DateTimeFormat().resolvedOptions();
    const spy = vi
      .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockReturnValue({ ...options, timeZone: 'Pacific/Kiritimati' });

    const dto = toServerDetailDto(row);

    spy.mockRestore();
    expect(dto.hostTimeZone).toBe('Pacific/Kiritimati');
  });
});

describe('server mapper unattended running (DSM-00417/00418)', () => {
  const problem = { reason: 'gave_up', at: '2026-11-02T15:30:00.000Z' } as const;
  const switched = { ...row, autoRestart: true, startWithAegis: true, autoStartProblem: problem };

  it('sends the switches and the problem with the detail', () => {
    expect(toServerDetailDto(switched)).toMatchObject({
      autoRestart: true,
      startWithAegis: true,
      autoStartProblem: problem,
    });
  });

  it('sends the problem with the summary', () => {
    expect(toServerSummaryDto(switched).autoStartProblem).toEqual(problem);
  });
});
