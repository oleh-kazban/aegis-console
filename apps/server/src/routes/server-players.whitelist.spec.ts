import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  addWhitelistEntriesResponseSchema,
  apiErrorResponseSchema,
  removeWhitelistEntryResponseSchema,
  serverPlayersSchema,
} from '@aegis/api-contracts';
import { servers } from '@aegis/database';

import { ALICE_UID, STEAM_ALICE, STEAM_BOB } from '../services/players/__fixtures__/rpt';

import {
  CAN_LINK_FILES,
  createHarness,
  disposeHarnesses,
  type Harness,
  hasBackupOf,
  linkDirectory,
  request,
  STOPPED_ID,
} from './__fixtures__/players-harness';

afterEach(disposeHarnesses);

const UID_SLASHES = 'ab//efgHiJkLmNoPqRsTuVwXyZ01234567+9/bcdef0=';

const add = (h: Harness, entries: { id: string; comment?: string }[]) =>
  request(h, 'POST', 'whitelist', { payload: { entries } });
const remove = (h: Harness, id: string) =>
  request(h, 'DELETE', `whitelist/${encodeURIComponent(id)}`);
const list = async (h: Harness) =>
  serverPlayersSchema.parse((await request(h, 'GET', 'players')).json());
const errorOf = (response: { json: () => unknown }) =>
  apiErrorResponseSchema.parse(response.json()).errorCode;

/** A comment, a blank line, a latin1 byte and a UTF-8 note, without a final newline. */
const HAND_EDITED = Buffer.concat([
  Buffer.from('// VIP staff\r\n\r\n', 'utf8'),
  Buffer.from([0x2f, 0x2f, 0x20, 0xff, 0xa0, 0x0d, 0x0a]),
  Buffer.from(`${STEAM_ALICE}\t// Аліса Р`, 'utf8'),
]);

describe('whitelist.txt routes (DSM-00204)', () => {
  it('creates the file while the server is stopped, and the entry shows as a row', async () => {
    const h = await createHarness();

    const response = await add(h, [{ id: STEAM_BOB, comment: 'Боб' }]);

    expect(response.statusCode).toBe(201);
    expect(addWhitelistEntriesResponseSchema.parse(response.json())).toEqual({
      added: [{ id: STEAM_BOB, idType: 'steam64', comment: 'Боб' }],
      skipped: [],
    });
    expect(fs.readFileSync(h.whitelistPath, 'utf8')).toBe(`${STEAM_BOB}\t// Боб\n`);
    expect((await list(h)).rows).toEqual([
      expect.objectContaining({
        steam64: STEAM_BOB,
        name: 'Боб',
        lastSeenAt: null,
        whitelist: { comment: 'Боб' },
      }),
    ]);
  });

  it('keeps the existing bytes, appends in the file line ending and backs the file up', async () => {
    const h = await createHarness();
    fs.writeFileSync(h.whitelistPath, HAND_EDITED);

    const response = await add(h, [{ id: STEAM_ALICE }, { id: STEAM_BOB, comment: 'Bob' }]);

    expect(response.json().skipped).toEqual([STEAM_ALICE]);
    expect(fs.readFileSync(h.whitelistPath)).toEqual(
      Buffer.concat([HAND_EDITED, Buffer.from(`\r\n${STEAM_BOB}\t// Bob\r\n`)]),
    );
    expect(hasBackupOf(h, HAND_EDITED)).toBe(true);
    expect((await list(h)).rows.map(row => row.name)).toContain('Аліса Р');
  });

  it('answers 409 for a single ID that is already listed and writes nothing', async () => {
    const h = await createHarness();
    fs.writeFileSync(h.whitelistPath, HAND_EDITED);

    const response = await add(h, [{ id: STEAM_ALICE }]);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)).toBe('WHITELIST_ENTRY_EXISTS');
    expect(fs.readFileSync(h.whitelistPath)).toEqual(HAND_EDITED);
  });

  it('reports every ID of a paste with nothing new as skipped', async () => {
    const h = await createHarness();
    fs.writeFileSync(h.whitelistPath, `${STEAM_ALICE}\n${STEAM_BOB}\n`);

    const response = await add(h, [{ id: STEAM_ALICE }, { id: STEAM_BOB }]);

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ added: [], skipped: [STEAM_ALICE, STEAM_BOB] });
  });

  it('lists and removes a UID that contains //', async () => {
    const h = await createHarness();
    await add(h, [{ id: UID_SLASHES }]);
    expect((await list(h)).rows.map(row => row.uid)).toEqual([UID_SLASHES]);

    const response = await remove(h, UID_SLASHES);

    expect(removeWhitelistEntryResponseSchema.parse(response.json())).toEqual({
      removed: true,
      playerId: UID_SLASHES,
    });
    expect(fs.readFileSync(h.whitelistPath, 'utf8')).toBe('');
  });

  it('removes the Steam64 and the UID entry of a player together', async () => {
    const h = await createHarness();
    fs.writeFileSync(
      h.whitelistPath,
      `// keep\r\n${ALICE_UID}\r\n${STEAM_BOB}\r\n${STEAM_ALICE} // Alice\r\n`,
    );

    expect((await remove(h, STEAM_ALICE)).statusCode).toBe(200);

    expect(fs.readFileSync(h.whitelistPath, 'utf8')).toBe(`// keep\r\n${STEAM_BOB}\r\n`);
  });

  it('removes a player listed only by the derived UID when asked by Steam64', async () => {
    const h = await createHarness();
    fs.writeFileSync(h.whitelistPath, `${ALICE_UID}\n`);

    expect((await remove(h, STEAM_ALICE)).statusCode).toBe(200);
    expect(fs.readFileSync(h.whitelistPath, 'utf8')).toBe('');
  });

  it.each([
    ['the file does not exist', null],
    ['the ID is not listed', `${STEAM_BOB}\n`],
  ])('answers 404 when %s', async (_label, content) => {
    const h = await createHarness();
    if (content) fs.writeFileSync(h.whitelistPath, content);

    const response = await remove(h, STEAM_ALICE);

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)).toBe('WHITELIST_ENTRY_NOT_FOUND');
  });

  it.each([
    ['a note with a second line', [{ id: STEAM_ALICE, comment: `a\n${STEAM_BOB}` }]],
    ['a bad ID', [{ id: '123' }]],
    ['a note over 120 characters', [{ id: STEAM_ALICE, comment: 'x'.repeat(121) }]],
    ['201 entries', Array.from({ length: 201 }, () => ({ id: STEAM_ALICE }))],
  ])('rejects %s with field errors and writes nothing', async (_label, entries) => {
    const h = await createHarness();

    const response = await add(h, entries);

    expect(response.statusCode).toBe(400);
    expect(apiErrorResponseSchema.parse(response.json()).fieldErrors).toBeTruthy();
    expect(fs.existsSync(h.whitelistPath)).toBe(false);
  });

  it('rejects a bad ID in the remove path', async () => {
    const h = await createHarness();

    expect((await remove(h, 'nobody')).statusCode).toBe(400);
  });

  it('answers 500 when the backup cannot be written', async () => {
    const h = await createHarness();
    fs.writeFileSync(h.whitelistPath, `${STEAM_BOB}\n`);
    const backups = path.join(h.dataDir, 'backups', 'configs');
    fs.rmSync(backups, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(backups), { recursive: true });
    fs.writeFileSync(backups, 'not a folder');

    const response = await add(h, [{ id: STEAM_ALICE }]);

    expect(response.statusCode).toBe(500);
    expect(errorOf(response)).toBe('CONFIG_BACKUP_FAILED');
    expect(fs.readFileSync(h.whitelistPath, 'utf8')).toBe(`${STEAM_BOB}\n`);
  });
});

describe('enableWhitelist flag', () => {
  it.each([
    ['1', 'enableWhitelist = 1;\n', true],
    ['0', 'enableWhitelist = 0;\n', false],
    ['not set', 'hostname = "x";\n', false],
  ])('is read from serverDZ.cfg: %s', async (_label, cfg, expected) => {
    const h = await createHarness();
    fs.writeFileSync(path.join(h.installDir, 'serverDZ.cfg'), cfg);

    expect((await list(h)).whitelistEnabled).toBe(expected);
  });

  it('is still read when whitelist.txt cannot be', async () => {
    const h = await createHarness();
    fs.writeFileSync(path.join(h.installDir, 'serverDZ.cfg'), 'enableWhitelist = 1;\n');
    fs.mkdirSync(h.whitelistPath);

    expect(await list(h)).toMatchObject({ whitelistAvailable: false, whitelistEnabled: true });
  });

  it('is unknown without a serverDZ.cfg', async () => {
    const h = await createHarness();

    expect((await list(h)).whitelistEnabled).toBeNull();
  });

  it('is unknown when serverDZ.cfg is not a regular file', async () => {
    const h = await createHarness();
    fs.mkdirSync(path.join(h.installDir, 'serverDZ.cfg'));

    expect(await list(h)).toMatchObject({ whitelistEnabled: null, whitelistAvailable: true });
  });
});

describe('whitelist.txt path refusals (SR-5)', () => {
  const expectRefused = async (h: Harness) => {
    for (const response of [await add(h, [{ id: STEAM_BOB }]), await remove(h, STEAM_ALICE)]) {
      expect(response.statusCode).toBe(400);
      expect(errorOf(response)).toBe('CONFIG_PATH_INVALID');
    }
    expect(await list(h)).toMatchObject({ whitelistAvailable: false, bansAvailable: true });
  };

  it('refuses a whitelist.txt that is a link', async () => {
    const h = await createHarness();
    const outside = path.join(h.dataDir, 'outside');
    fs.mkdirSync(outside);
    linkDirectory(outside, h.whitelistPath);

    await expectRefused(h);

    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it.skipIf(!CAN_LINK_FILES)('refuses a symlinked whitelist.txt file', async () => {
    const h = await createHarness();
    const target = path.join(h.dataDir, 'outside.txt');
    fs.writeFileSync(target, `${STEAM_ALICE}\n`);
    fs.symlinkSync(target, h.whitelistPath, 'file');

    await expectRefused(h);

    expect(fs.readFileSync(target, 'utf8')).toBe(`${STEAM_ALICE}\n`);
  });

  it.each([
    ['a relative install path', 'relative/dayz', 'installPathInvalid'],
    [
      'a missing install folder',
      path.join(path.parse(process.cwd()).root, 'aegis-no-such-dir'),
      'installDirMissing',
    ],
  ])('refuses %s', async (_label, installPath, reason) => {
    const h = await createHarness();
    h.db.db.update(servers).set({ installPath }).where(eq(servers.id, STOPPED_ID)).run();

    const refused = await add(h, [{ id: STEAM_BOB }]);
    expect(errorOf(refused)).toBe('CONFIG_PATH_INVALID');
    expect(refused.json().params).toEqual({ reason });
    expect((await list(h)).whitelistAvailable).toBe(false);
  });
});
