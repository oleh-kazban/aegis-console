import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  apiErrorResponseSchema,
  createServerBanResponseSchema,
  removeServerBanResponseSchema,
  serverPlayersSchema,
} from '@aegis/api-contracts';
import { servers } from '@aegis/database';

import {
  CAN_LINK_FILES,
  createHarness,
  disposeHarnesses,
  GUID_ONE,
  GUID_TWO,
  type Harness,
  hasBackupOf,
  linkDirectory,
  request,
  RUNNING_ID,
  writeBans,
} from './__fixtures__/players-harness';

afterEach(disposeHarnesses);

const IP = '203.0.113.7';
const PAST = 1_000;

const add = (h: Harness, target = GUID_ONE, durationMinutes = 0, serverId?: string) =>
  request(h, 'POST', 'bans', {
    payload: { target, durationMinutes, reason: 'Cheating' },
    serverId,
  });
const lift = (h: Harness, target = GUID_ONE, serverId?: string) =>
  request(h, 'DELETE', `bans/${target}`, { serverId });
const list = async (h: Harness) =>
  serverPlayersSchema.parse((await request(h, 'GET', 'players')).json());
const errorOf = (response: { json: () => unknown }) =>
  apiErrorResponseSchema.parse(response.json()).errorCode;

/** Comments, blank and junk lines, a latin1 byte, mixed endings and a UTF-8 reason. */
const HAND_EDITED = Buffer.concat([
  Buffer.from('// imported list\r\n\r\nnot a ban line\n', 'utf8'),
  Buffer.from([0x2f, 0x2f, 0x20, 0xff, 0xa0, 0x0d, 0x0a]),
  Buffer.from(`${GUID_TWO} -1 чіт Р\r\n`, 'utf8'),
]);

describe('bans.txt routes (DSM-00199)', () => {
  it('adds a ban for a stopped server, which then shows as a row', async () => {
    const h = await createHarness();

    const response = await add(h, GUID_ONE.toUpperCase());

    expect(response.statusCode).toBe(201);
    const ban = { target: GUID_ONE, targetType: 'guid', expiresAt: null, reason: 'Cheating' };
    expect(createServerBanResponseSchema.parse(response.json())).toEqual({
      ban,
      reload: 'not-running',
    });
    expect(fs.readFileSync(h.bansPath, 'utf8')).toBe(`${GUID_ONE} -1 Cheating\n`);
    expect((await list(h)).rows).toEqual([expect.objectContaining({ guid: GUID_ONE, ban })]);
  });

  it('writes the expiry of a timed ban', async () => {
    const h = await createHarness();
    const before = Math.floor(Date.now() / 1000);

    const response = await add(h, IP, 60);

    const { ban } = createServerBanResponseSchema.parse(response.json());
    const expiry = Date.parse(ban.expiresAt ?? '') / 1000;
    expect(expiry).toBeGreaterThanOrEqual(before + 3600);
    expect(expiry).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 3600);
    expect(fs.readFileSync(h.bansPath, 'utf8')).toBe(`${IP} ${expiry} Cheating\n`);
  });

  it('changes no other byte when adding and lifting, and keeps a backup', async () => {
    const h = await createHarness();
    writeBans(h, HAND_EDITED);

    expect((await add(h)).statusCode).toBe(201);

    const added = Buffer.from(`${GUID_ONE} -1 Cheating\r\n`);
    expect(fs.readFileSync(h.bansPath)).toEqual(Buffer.concat([HAND_EDITED, added]));
    expect(hasBackupOf(h, HAND_EDITED)).toBe(true);

    expect((await lift(h)).statusCode).toBe(200);

    expect(fs.readFileSync(h.bansPath)).toEqual(HAND_EDITED);
  });

  it('shows a UTF-8 reason written by someone else', async () => {
    const h = await createHarness();
    writeBans(h, HAND_EDITED);

    expect((await list(h)).rows[0]?.ban?.reason).toBe('чіт Р');
  });

  it('refuses a second active ban without naming the target', async () => {
    const h = await createHarness();
    await add(h, IP);

    const response = await add(h, IP);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)).toBe('BAN_ALREADY_EXISTS');
    expect(response.body).not.toContain(IP);
  });

  it('does not show an expired ban and replaces its line when banned again', async () => {
    const h = await createHarness();
    writeBans(h, `${GUID_ONE} ${PAST} old\n${GUID_TWO} ${PAST} other\n`);
    expect((await list(h)).rows).toEqual([]);

    expect((await add(h)).statusCode).toBe(201);

    expect(fs.readFileSync(h.bansPath, 'utf8')).toBe(
      `${GUID_TWO} ${PAST} other\n${GUID_ONE} -1 Cheating\n`,
    );
  });

  it('lifts every line of a target', async () => {
    const h = await createHarness();
    writeBans(h, `${IP} -1 a\n${GUID_TWO} -1 b\n${IP} ${PAST} c\n`);

    const response = await lift(h, IP);

    expect(removeServerBanResponseSchema.parse(response.json())).toEqual({
      removed: true,
      target: IP,
      reload: 'not-running',
    });
    expect(fs.readFileSync(h.bansPath, 'utf8')).toBe(`${GUID_TWO} -1 b\n`);
  });

  it.each([
    ['there is no BattlEye folder', null],
    ['the target is not listed', `${GUID_TWO} -1\n`],
  ])('answers 404 when %s', async (_label, content) => {
    const h = await createHarness();
    if (content) writeBans(h, content);

    const response = await lift(h);

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)).toBe('BAN_NOT_FOUND');
  });

  it.each([
    ['a bad target', { target: 'nobody', durationMinutes: 0 }],
    ['a non-ASCII reason', { target: GUID_ONE, durationMinutes: 0, reason: 'чіт' }],
  ])('rejects %s and writes nothing', async (_label, payload) => {
    const h = await createHarness();

    const response = await request(h, 'POST', 'bans', { payload });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toBe('VALIDATION_FAILED');
    expect(fs.existsSync(h.bansPath)).toBe(false);
  });

  it('rejects a bad target in the lift path', async () => {
    const h = await createHarness();

    expect((await lift(h, 'nobody')).statusCode).toBe(400);
  });
});

describe('reload result of a ban change', () => {
  it('reports that the running server reloaded', async () => {
    const h = await createHarness();

    const added = await add(h, GUID_ONE, 60, RUNNING_ID);
    const lifted = await lift(h, GUID_ONE, RUNNING_ID);

    expect(added.json().reload).toBe('reloaded');
    expect(lifted.json().reload).toBe('reloaded');
    expect(h.players.commands).toEqual(['loadBans', 'loadBans']);
  });

  it('reports a failed reload but keeps the saved change', async () => {
    const h = await createHarness();
    h.players.commandResult = () => ({ ok: false, error: 'timeout', message: 'x' });

    const response = await add(h, GUID_ONE, 0, RUNNING_ID);

    expect(response.statusCode).toBe(201);
    expect(response.json().reload).toBe('not-reloaded');
    expect(fs.readFileSync(h.bansPath, 'utf8')).toContain(GUID_ONE);
  });

  it.each([
    ['starting', 'not-reloaded'],
    ['stopping', 'not-reloaded'],
    ['failed', 'not-running'],
  ] as const)('answers for a %s server with %s', async (status, reload) => {
    const h = await createHarness();
    h.db.db.update(servers).set({ status }).where(eq(servers.id, RUNNING_ID)).run();

    const response = await add(h, GUID_ONE, 0, RUNNING_ID);

    expect(response.json().reload).toBe(reload);
    expect(h.players.commands).toEqual([]);
  });
});

describe('bans.txt path refusals (SR-5)', () => {
  /** A folder outside the install holding a ban list that must not change. */
  const outside = (h: Harness) => {
    const dir = path.join(h.dataDir, 'outside');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'bans.txt'), `${GUID_TWO} -1\n`);
    return dir;
  };

  const expectRefused = async (h: Harness) => {
    for (const response of [await add(h), await lift(h, GUID_TWO)]) {
      expect(response.statusCode).toBe(400);
      expect(errorOf(response)).toBe('CONFIG_PATH_INVALID');
    }
    const body = await list(h);
    expect(body.bansAvailable).toBe(false);
    expect(body.whitelistAvailable).toBe(true);
  };

  it('refuses a linked BattlEye folder', async () => {
    const h = await createHarness();
    const dir = outside(h);
    fs.mkdirSync(h.profileDir);
    linkDirectory(dir, path.dirname(h.bansPath));

    await expectRefused(h);

    expect(fs.readFileSync(path.join(dir, 'bans.txt'), 'utf8')).toBe(`${GUID_TWO} -1\n`);
  });

  it('refuses a bans.txt that is a link', async () => {
    const h = await createHarness();
    const dir = outside(h);
    fs.mkdirSync(path.dirname(h.bansPath), { recursive: true });
    linkDirectory(dir, h.bansPath);

    await expectRefused(h);

    expect(fs.readdirSync(dir)).toEqual(['bans.txt']);
  });

  it.skipIf(!CAN_LINK_FILES)('refuses a symlinked bans.txt file', async () => {
    const h = await createHarness();
    const target = path.join(outside(h), 'bans.txt');
    fs.mkdirSync(path.dirname(h.bansPath), { recursive: true });
    fs.symlinkSync(target, h.bansPath, 'file');

    await expectRefused(h);

    expect(fs.readFileSync(target, 'utf8')).toBe(`${GUID_TWO} -1\n`);
  });

  it('refuses a BattlEye entry that is a file', async () => {
    const h = await createHarness();
    fs.mkdirSync(h.profileDir);
    fs.writeFileSync(path.dirname(h.bansPath), 'x');

    expect(errorOf(await add(h))).toBe('CONFIG_PATH_INVALID');
    expect((await list(h)).bansAvailable).toBe(false);
  });

  it('reads an existing profile folder without BattlEye as no bans', async () => {
    const h = await createHarness();
    fs.mkdirSync(h.profileDir);

    expect(await list(h)).toMatchObject({ bansAvailable: true, rows: [] });
  });
});
