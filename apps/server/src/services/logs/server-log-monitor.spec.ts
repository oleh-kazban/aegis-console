import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SERVER_LOG_ALERT_EVENT, type ServerLogAlertDto } from '@aegis/api-contracts';

import { ServerLogMonitor } from './server-log-monitor';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-monitor-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('ServerLogMonitor (Tier 3)', () => {
  it('starts from EOF on initial attach, emits diagnostic alerts on new lines, and respects cooldowns', async () => {
    const rptPath = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rptPath, '10:00:00 Unhandled exception: Access Violation\n');

    let clock = 1_000_000;
    const broadcastEvents: { event: string; data: ServerLogAlertDto }[] = [];
    const monitor = new ServerLogMonitor({
      listActiveServers: () => [{ id: 'srv-1', name: 'Main', profilesDir: dir }],
      broadcast: (event, data) => broadcastEvents.push({ event, data }),
      cooldownMs: 30_000,
      now: () => clock,
    });

    // Initial attach ignores historical crash line
    await monitor.tick();
    expect(broadcastEvents).toHaveLength(0);

    // New diagnostic line fires alert
    fs.appendFileSync(rptPath, '10:01:00 Can\'t compile "World" script module!\n');
    await monitor.tick();
    expect(broadcastEvents).toHaveLength(1);
    expect(broadcastEvents[0]).toMatchObject({
      event: SERVER_LOG_ALERT_EVENT,
      data: {
        serverId: 'srv-1',
        kind: 'rpt',
        alertKind: 'diagnostic',
        diagnosticCode: 'script_compile_error',
      },
    });

    // Same diagnostic within cooldown is suppressed
    clock += 5_000;
    fs.appendFileSync(rptPath, '10:01:05 Can\'t compile "World" script module!\n');
    await monitor.tick();
    expect(broadcastEvents).toHaveLength(1);

    // After cooldown expires, it fires again
    clock += 35_000;
    fs.appendFileSync(rptPath, '10:01:40 Can\'t compile "World" script module!\n');
    await monitor.tick();
    expect(broadcastEvents).toHaveLength(2);
    expect(monitor.getAlerts('srv-1')).toHaveLength(2);

    monitor.clearAlerts('srv-1');
    expect(monitor.getAlerts('srv-1')).toEqual([]);
  });

  it('detects an error storm when error count crosses threshold in the sliding window', async () => {
    const scriptPath = path.join(dir, 'script_1.log');
    fs.writeFileSync(scriptPath, '10:00:00 SCRIPT (I): ready\n');

    const broadcastEvents: ServerLogAlertDto[] = [];
    const monitor = new ServerLogMonitor({
      listActiveServers: () => [{ id: 'srv-1', name: 'Main', profilesDir: dir }],
      broadcast: (_event, data) => broadcastEvents.push(data),
      stormThreshold: 5,
      stormWindowMs: 10_000,
    });

    await monitor.tick();

    const burst = Array.from({ length: 6 }, (_, i) => `10:00:01 SCRIPT    (E): boom ${i}\n`).join(
      '',
    );
    fs.appendFileSync(scriptPath, burst);
    await monitor.tick();

    expect(broadcastEvents).toHaveLength(1);
    expect(broadcastEvents[0]).toMatchObject({
      kind: 'script',
      alertKind: 'error_storm',
      count: 6,
    });
  });
});
