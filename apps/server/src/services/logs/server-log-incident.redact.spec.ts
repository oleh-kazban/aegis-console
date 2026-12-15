import { describe, expect, it } from 'vitest';

import { redactIncidentLine } from './server-log-incident';

const R = '[REDACTED]';

describe('redactIncidentLine credentials (AC-4)', () => {
  it.each([
    ['passwordAdmin = "pa ss";', 'pa ss'],
    ['access_token=abc123', 'abc123'],
    ['steam_password: hunter2', 'hunter2'],
    ['api_key=k-1', 'k-1'],
    ['secret=s3', 's3'],
    ['token=t1', 't1'],
    ['{"password": "x y"}', 'x y'],
    ['Authorization: Bearer abc.def', 'abc.def'],
    ['Authorization: Basic dXNlcjpwdw==', 'dXNlcjpwdw'],
  ])('hides the value in %s', (line, secret) => {
    const clean = redactIncidentLine(line);

    expect(clean).not.toContain(secret);
    expect(clean).toContain(R);
  });

  it('keeps the key and the text around a quoted secret', () => {
    expect(redactIncidentLine('passwordAdmin = "pa ss"; next=1')).toMatch(
      /^passwordAdmin\s*=\s*\[REDACTED\]; next=1$/,
    );
  });

  it('replaces a Discord webhook', () => {
    expect(redactIncidentLine('post https://discord.com/api/webhooks/123/abc_DEF now')).toBe(
      'post [REDACTED_WEBHOOK] now',
    );
  });

  it('leaves unrelated text untouched', () => {
    const line = '12:30:45 SCRIPT (E): Class::Function failed at scripts/4_world/a.c:10';
    expect(redactIncidentLine(line)).toBe(line);
  });
});

describe('redactIncidentLine addresses (AC-4)', () => {
  it.each([
    ['from 192.0.2.10 ok', 'from [REDACTED_IP] ok'],
    ['from 2001:0db8:0000:0000:0000:0000:0000:0001 ok', 'from [REDACTED_IP] ok'],
    ['from 2001:db8::1 ok', 'from [REDACTED_IP] ok'],
    ['from ::ffff:192.0.2.10 ok', 'from [REDACTED_IP] ok'],
    ['from [2001:db8::1]:2302 ok', 'from [REDACTED_IP] ok'],
  ])('scrubs %s', (line, expected) => {
    expect(redactIncidentLine(line)).toBe(expected);
  });

  it('keeps clock times', () => {
    expect(redactIncidentLine('12:30:45 started 1:2:3')).toBe('12:30:45 started 1:2:3');
  });
});

describe('redactIncidentLine home paths (AC-4)', () => {
  it.each([
    ['open C:\\Users\\Alice\\Docs\\a.log', 'open [REDACTED_HOME]\\Docs\\a.log'],
    ['open c:/users/alice/Docs/a.log', 'open [REDACTED_HOME]/Docs/a.log'],
    ['open D:\\USERS\\Alice Smith\\Docs\\a.log', 'open [REDACTED_HOME]\\Docs\\a.log'],
    ['open /home/alice/server/a.log', 'open [REDACTED_HOME]/server/a.log'],
  ])('scrubs %s', (line, expected) => {
    expect(redactIncidentLine(line)).toBe(expected);
  });
});

describe('redactIncidentLine identities (AC-4)', () => {
  it('replaces Steam ids, GUIDs and Bohemia UIDs', () => {
    const uid = `${'A'.repeat(42)}_=`;
    const line = `id 76561190000000001 guid ${'0123456789abcdef'.repeat(2)} uid ${uid}`;

    expect(redactIncidentLine(line)).toBe('id [steam-id] guid [guid] uid [uid]');
  });

  it('keeps numbers that only look like ids', () => {
    expect(redactIncidentLine('7656119000000000 and 12345678901234567890')).toBe(
      '7656119000000000 and 12345678901234567890',
    );
  });

  it('replaces player names', () => {
    expect(redactIncidentLine('Player "Alice Q" (id=x) hit')).toBe('Player [player] (id=x) hit');
    expect(redactIncidentLine('"Bob" connected')).toBe('[player] connected');
    expect(redactIncidentLine('"Bob" disconnected')).toBe('[player] disconnected');
    expect(redactIncidentLine('"Bob" (id=abc)')).toBe('[player] (id=abc)');
    expect(redactIncidentLine('say "hello" there')).toBe('say "hello" there');
  });
});
