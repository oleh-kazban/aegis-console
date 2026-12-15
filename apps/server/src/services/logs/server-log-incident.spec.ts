import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Server } from '@aegis/database';

import { buildIncidentSnapshot, redactIncidentLine } from './server-log-incident';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-incident-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('redactIncidentLine (Tier 2)', () => {
  it('scrubs IPv4 addresses, passwords/tokens, Discord webhooks, and user home paths', () => {
    const raw =
      'Player connected from 203.0.113.42 rconPassword=supersecret url=https://discord.com/api/webhooks/123/abc path=C:\\Users\\alice\\DayZ /home/bob/dayz';
    const clean = redactIncidentLine(raw);

    expect(clean).not.toContain('203.0.113.42');
    expect(clean).not.toContain('supersecret');
    expect(clean).not.toContain('discord.com/api/webhooks');
    expect(clean).not.toContain('C:\\Users\\alice');
    expect(clean).not.toContain('/home/bob');
    expect(clean).toContain('[REDACTED_IP]');
    expect(clean).toContain('rconPassword=[REDACTED]');
    expect(clean).toContain('[REDACTED_WEBHOOK]');
    expect(clean).toContain('[REDACTED_HOME]');
  });
});

describe('buildIncidentSnapshot (Tier 2)', () => {
  it('assembles redacted RPT, Script, and Crash sections and excludes ADM logs', async () => {
    fs.writeFileSync(path.join(dir, 'server.RPT'), '10:00:00 ip=198.51.100.7 boot\n');
    fs.writeFileSync(path.join(dir, 'script_1.log'), '10:00:01 SCRIPT (E): boom\n');
    fs.writeFileSync(path.join(dir, 'server.ADM'), '10:00:02 Player secret chat\n');

    const server = {
      id: 'srv-1',
      name: 'Chernarus Main',
      status: 'running',
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2306,
    } as Server;

    const snapshot = await buildIncidentSnapshot({
      server,
      profilesDir: dir,
      now: new Date('2026-11-17T12:00:00.000Z'),
    });

    expect(snapshot.fileName).toBe('incident-chernarus-main-2026-11-17T12-00-00.txt');
    expect(snapshot.body).toContain('RPT LOG');
    expect(snapshot.body).toContain('SCRIPT LOG');
    expect(snapshot.body).toContain('CRASH LOG');
    expect(snapshot.body).toContain('[REDACTED_IP]');
    expect(snapshot.body).not.toContain('198.51.100.7');
    expect(snapshot.body).not.toContain('Player secret chat');
  });
});
