import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LOG_LINE_MAX_LENGTH, type ServerLogAlertDto } from '@aegis/api-contracts';

import { type MonitoredServerTarget, ServerLogMonitor } from './server-log-monitor';

const COMPILE_ERROR = 'Can\'t compile "World" script module!';

let dir: string;
let servers: MonitoredServerTarget[];
let alerts: ServerLogAlertDto[];

function createMonitor(extra: { cooldownMs?: number; stormThreshold?: number } = {}) {
  return new ServerLogMonitor({
    listActiveServers: () => servers,
    broadcast: (_event, data) => alerts.push(data),
    ...extra,
  });
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-monitor-cursor-'));
  servers = [{ id: 'srv-1', name: 'Main', profilesDir: dir }];
  alerts = [];
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('ServerLogMonitor file cursors (AC-5)', () => {
  it('reads a newer file from its first byte after a restart', async () => {
    fs.writeFileSync(path.join(dir, 'DayZServer_x64_1.RPT'), 'old line\n');
    const monitor = createMonitor();
    await monitor.tick();

    // The new RPT already holds a boot fault when the monitor first sees it.
    fs.writeFileSync(path.join(dir, 'DayZServer_x64_2.RPT'), `${COMPILE_ERROR}\n`);
    await monitor.tick();

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      file: 'DayZServer_x64_2.RPT',
      diagnosticCode: 'script_compile_error',
    });
  });

  it('restarts from the beginning when the file shrinks', async () => {
    const rpt = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rpt, 'a long historical line that is not a fault at all\n');
    const monitor = createMonitor();
    await monitor.tick();

    fs.writeFileSync(rpt, `${COMPILE_ERROR}\n`);
    await monitor.tick();

    expect(alerts).toHaveLength(1);
  });

  it('waits for the newline before it inspects a partial line', async () => {
    const rpt = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rpt, '');
    const monitor = createMonitor();
    await monitor.tick();

    fs.appendFileSync(rpt, 'Can\'t compile "World"');
    await monitor.tick();
    expect(alerts).toHaveLength(0);

    fs.appendFileSync(rpt, ' script module!\n');
    await monitor.tick();
    expect(alerts).toHaveLength(1);
  });

  it('drops an endless line without a newline so memory stays bounded', async () => {
    const rpt = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rpt, '');
    const monitor = createMonitor();
    await monitor.tick();

    fs.appendFileSync(rpt, 'x'.repeat(LOG_LINE_MAX_LENGTH * 2 + 1));
    await monitor.tick();
    fs.appendFileSync(rpt, `tail\n${COMPILE_ERROR}\n`);
    await monitor.tick();

    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.message).toBe(COMPILE_ERROR);
  });

  it('starts from the end of the file again after a server left and came back', async () => {
    const rpt = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rpt, '');
    const monitor = createMonitor();
    await monitor.tick();

    const [server] = servers;
    servers = [];
    await monitor.tick();
    fs.appendFileSync(rpt, `${COMPILE_ERROR}\n`);
    servers = server ? [server] : [];
    await monitor.tick();

    expect(alerts).toHaveLength(0);
  });

  it('skips a server without a profiles folder', async () => {
    servers = [{ id: 'srv-2', name: 'Broken', profilesDir: null }];
    const monitor = createMonitor();

    await monitor.tick();
    await monitor.tick();

    expect(alerts).toHaveLength(0);
  });

  it('keeps only the 50 newest alerts of a server, newest first', async () => {
    const rpt = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rpt, '');
    const monitor = createMonitor({ cooldownMs: 0 });
    await monitor.tick();

    const lines = Array.from({ length: 60 }, (_, i) => `${COMPILE_ERROR} #${i}\n`).join('');
    fs.appendFileSync(rpt, lines);
    await monitor.tick();

    const kept = monitor.getAlerts('srv-1');
    expect(alerts).toHaveLength(60);
    expect(kept).toHaveLength(50);
    expect(kept[0]?.message).toContain('#59');
    expect(kept[49]?.message).toContain('#10');
  });

  it('stops polling after close', async () => {
    const rpt = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rpt, '');
    const monitor = createMonitor();
    monitor.start();
    monitor.start();
    await monitor.tick();
    monitor.close();

    fs.appendFileSync(rpt, `${COMPILE_ERROR}\n`);
    await monitor.tick();

    // close() dropped the cursor, so the next tick attaches at the end of the file again.
    expect(alerts).toHaveLength(0);
  });
});
