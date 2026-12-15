import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ServerLogAlertDto } from '@aegis/api-contracts';

import { ServerLogMonitor } from './server-log-monitor';

const RAW_STORM_LINE = 'SCRIPT    (E): login failed token=abc123 from 198.51.100.4';
const COMPILE = 'Can\'t compile "World" script module!';
let dir: string;
let sent: ServerLogAlertDto[];
let monitor: ServerLogMonitor;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-monitor-redact-'));
  sent = [];
  monitor = new ServerLogMonitor({
    listActiveServers: () => [{ id: 'srv-1', name: 'Main', profilesDir: dir }],
    broadcast: (_event, data) => sent.push(data),
    stormThreshold: 2,
    cooldownMs: 0,
  });
});

afterEach(() => {
  monitor.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('monitor alerts are redacted (AC-4, AC-5)', () => {
  it('scrubs secrets and addresses from a diagnostic alert before the ring buffer and the broadcast', async () => {
    const rpt = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rpt, '');
    await monitor.tick();

    fs.appendFileSync(rpt, `${COMPILE} from 192.0.2.7 password=hunter2 C:\\Users\\alice\\x\n`);
    await monitor.tick();

    const [alert] = sent;
    expect(alert).toBeDefined();
    for (const text of [alert?.message ?? '', monitor.getAlerts('srv-1')[0]?.message ?? '']) {
      expect(text).toContain('[REDACTED_IP]');
      expect(text).not.toMatch(/192\.0\.2\.7|hunter2|alice/);
    }
    expect(alert).toMatchObject({
      kind: 'rpt',
      file: 'DayZServer_x64_1.RPT',
      serverId: 'srv-1',
      diagnosticCode: 'script_compile_error',
      count: 1,
    });
  });

  it('scrubs the message and the search hint of an error storm', async () => {
    const script = path.join(dir, 'script_1.log');
    fs.writeFileSync(script, '');
    await monitor.tick();

    fs.appendFileSync(
      script,
      'SCRIPT    (E): login failed token=abc123 from 198.51.100.4\nSCRIPT    (E): login failed token=abc123 from 198.51.100.4\n',
    );
    await monitor.tick();

    const [alert] = sent;
    expect(alert).toMatchObject({ alertKind: 'error_storm', kind: 'script', count: 2 });
    expect(`${alert?.message} ${alert?.searchHint}`).not.toMatch(/abc123|198\.51\.100\.4/);
    const hint = alert?.searchHint ?? '';
    expect(hint.length).toBeGreaterThan(0);
    expect(RAW_STORM_LINE.startsWith(hint)).toBe(true);
  });
});

describe('storm search hint (CR-9)', () => {
  const storm = async (line: string) => {
    const script = path.join(dir, 'script_1.log');
    fs.writeFileSync(script, '');
    monitor = new ServerLogMonitor({
      listActiveServers: () => [{ id: 'srv-1', name: 'Main', profilesDir: dir }],
      broadcast: (_event, data) => sent.push(data),
      stormThreshold: 1,
    });
    await monitor.tick();
    fs.appendFileSync(script, `${line}\n`);
    await monitor.tick();
    return sent[0];
  };

  it('uses the first 60 characters of a line that redaction leaves alone', async () => {
    const line = `SCRIPT    (E): ${'word '.repeat(30)}`.trimEnd();

    const alert = await storm(line);

    expect(alert?.searchHint).toBe(line.slice(0, 60));
  });

  it('keeps only the whole words before the first redacted part', async () => {
    const alert = await storm('SCRIPT    (E): connect failed from 198.51.100.4 port 2302');

    expect(alert?.searchHint).toBe('SCRIPT    (E): connect failed from');
  });

  it('never puts a secret, address, id or player name into the hint', async () => {
    for (const secret of ['hunter2', '198.51.100.4', '76561190000000001', 'Zed Q']) {
      const isName = secret === 'Zed Q';
      const keyed = secret.startsWith('7') ? 'id' : 'password';
      const line = isName
        ? `SCRIPT    (E): kicked Player "${secret}" (id=x)`
        : `SCRIPT    (E): failed ${keyed}=${secret}`;
      sent.length = 0;

      const alert = await storm(line);

      expect(alert?.searchHint).not.toContain(secret);
      expect(alert?.message).not.toContain(secret);
    }
  });

  it('falls back to the redacted text when nothing safe precedes the secret', async () => {
    const alert = await storm('198.51.100.4 exception');

    expect(alert?.searchHint).toBe('[REDACTED_IP] exception');
  });
});

describe('monitor attach rules (AC-5)', () => {
  it('reads a crash log that first appears for an already-seen server from its start', async () => {
    fs.writeFileSync(path.join(dir, 'DayZServer_x64_1.RPT'), 'boot\n');
    await monitor.tick();

    fs.writeFileSync(path.join(dir, 'crash_1.log'), 'Unhandled exception: Access Violation\n');
    await monitor.tick();

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'crash', diagnosticCode: 'native_crash' });
  });

  it('ignores a crash log that already exists when the server is first seen', async () => {
    fs.writeFileSync(path.join(dir, 'crash_1.log'), 'Unhandled exception: Access Violation\n');

    await monitor.tick();
    await monitor.tick();

    expect(sent).toEqual([]);
  });

  it('forgets a server that is no longer active, so it attaches at the end again', async () => {
    const crash = path.join(dir, 'crash_1.log');
    fs.writeFileSync(crash, '');
    let active = true;
    monitor = new ServerLogMonitor({
      listActiveServers: () => (active ? [{ id: 'srv-1', name: 'Main', profilesDir: dir }] : []),
      broadcast: (_event, data) => sent.push(data),
    });
    await monitor.tick();
    active = false;
    await monitor.tick();
    fs.appendFileSync(crash, 'Unhandled exception: Access Violation\n');
    active = true;

    await monitor.tick();

    expect(sent).toEqual([]);
  });

  it('forgets cooldowns, seen servers and cursors on close', async () => {
    const rpt = path.join(dir, 'DayZServer_x64_1.RPT');
    fs.writeFileSync(rpt, '');
    monitor = new ServerLogMonitor({
      listActiveServers: () => [{ id: 'srv-1', name: 'Main', profilesDir: dir }],
      broadcast: (_event, data) => sent.push(data),
      cooldownMs: 3_600_000,
      now: () => 1_000,
    });
    await monitor.tick();
    fs.appendFileSync(rpt, `${COMPILE}\n`);
    await monitor.tick();
    expect(sent).toHaveLength(1);

    monitor.close();
    await monitor.tick(); // attaches at the end of the file again
    fs.appendFileSync(rpt, `${COMPILE}\n`);
    await monitor.tick();

    expect(sent).toHaveLength(2);
  });
});
