import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ServerLogAlertDto } from '@aegis/api-contracts';

import { matchDiagnosticLine } from './server-log-diagnostics';
import { ServerLogMonitor } from './server-log-monitor';
import { summarizeLogFile } from './server-log-summary';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-monitor-mission-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('ServerLogMonitor mission load failure', () => {
  it('raises a mission_load_failed alert when the mission init script does not compile', async () => {
    const files = ['DayZServer_x64_1.RPT', 'script_1.log', 'crash_1.log'].map(name =>
      path.join(dir, name),
    );
    files.forEach(file => fs.writeFileSync(file, ''));
    const sent: ServerLogAlertDto[] = [];
    const monitor = new ServerLogMonitor({
      listActiveServers: () => [{ id: 'srv-1', name: 'Main', profilesDir: dir }],
      broadcast: (_event, data) => sent.push(data),
    });
    await monitor.tick();

    // The stray apostrophe is what the engine writes. The crash log has the message bare.
    const [rpt, script, crash] = files;
    const bare = "Can't compile mission init script'!\n";
    fs.appendFileSync(rpt, `17:06:36.947  SCRIPT    (E): ${bare}`);
    fs.appendFileSync(script, `17:06:36.947  SCRIPT    (E): ${bare}`);
    fs.appendFileSync(crash, bare);
    await monitor.tick();

    expect(sent.map(alert => [alert.kind, alert.diagnosticCode])).toEqual([
      ['rpt', 'mission_load_failed'],
      ['script', 'mission_load_failed'],
      ['crash', 'mission_load_failed'],
    ]);
  });
});

const NO_MAIN =
  '17:06:39.719 Mission script has no main function, player connect will stay disabled!';

describe('mission load failure diagnostic', () => {
  it('reports a mission script without a main function as mission_load_failed', () => {
    expect(matchDiagnosticLine(NO_MAIN)?.code).toBe('mission_load_failed');
  });

  it.each([
    '17:06:36.947 Chat("Bob"): Can\'t compile mission init script\'!',
    '17:06:36.947 Chat("Bob"): Mission script has no main function',
    '17:06:36.947 Chat("Bob"): SCRIPT    (E): Can\'t compile mission init script\'!',
    '10:00:03 | Chat("Alice"(id=uidA=)): Mission script has no main function',
    '17:06:36.947 SCRIPT       : Mission read.',
    '17:06:36.947  SCRIPT    (E): NULL pointer to instance',
    '',
  ])('raises no diagnostic for the line %j', line => {
    expect(matchDiagnosticLine(line)).toBeNull();
  });

  it('keeps script_compile_error for a World script module failure', () => {
    const line = '17:06:36.947  SCRIPT    (E): Can\'t compile "World" script module!';

    expect(matchDiagnosticLine(line)?.code).toBe('script_compile_error');
  });

  it('lists the mission load failure in the log summary', async () => {
    const filePath = path.join(dir, 'script_1.log');
    fs.writeFileSync(filePath, `17:06:36.000 SCRIPT       : ready\n${NO_MAIN}\n`);

    const res = await summarizeLogFile({ filePath, fileSize: fs.statSync(filePath).size });

    expect(res.diagnostics.map(d => [d.code, d.lineNumber])).toEqual([['mission_load_failed', 2]]);
  });
});
