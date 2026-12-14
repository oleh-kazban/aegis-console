import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiErrorResponseSchema, serverPlayersSchema } from '@aegis/api-contracts';
import { servers } from '@aegis/database';

import { signSession } from '../__fixtures__/session-token';
import {
  ALICE_GUID,
  ALICE_UID,
  connectLine,
  rptName,
  STEAM_ALICE,
} from '../services/players/__fixtures__/rpt';

import {
  createHarness,
  disposeHarnesses,
  GUID_ONE,
  type Harness,
  PASSWORD,
  request,
  RUNNING_ID,
  STOPPED_ID,
  writeBans,
} from './__fixtures__/players-harness';

afterEach(disposeHarnesses);

const get = (h: Harness, id = RUNNING_ID, token: string | null = h.adminToken) =>
  h.app.inject({
    method: 'GET',
    url: `/api/v1/servers/${id}/players`,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
const list = async (h: Harness, id = RUNNING_ID) =>
  serverPlayersSchema.parse((await get(h, id)).json());
const post = (h: Harness, action: string, payload?: Record<string, unknown>) =>
  request(h, 'POST', action, { payload, serverId: RUNNING_ID });

/** A recent RPT file in the profile folder with one connect line. */
function writeRpt(h: Harness): void {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, '0');
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  fs.mkdirSync(h.profileDir, { recursive: true });
  fs.writeFileSync(
    path.join(h.profileDir, rptName(`${date}_00-00-00`)),
    `${connectLine('0:00:01.000', 'Alice', STEAM_ALICE)}\n`,
  );
}

describe('GET /api/v1/servers/:id/players', () => {
  it('returns one row per connected player without the RCON password', async () => {
    const h = await createHarness();

    const response = await get(h);

    expect(response.statusCode).toBe(200);
    const body = serverPlayersSchema.parse(response.json());
    expect(body.available && body.rows).toEqual([
      expect.objectContaining({
        key: GUID_ONE,
        name: 'Survivor One',
        slot: 0,
        online: true,
        ip: '192.0.2.10',
      }),
      expect.objectContaining({ key: 'slot:1', guid: null, online: true, lobby: true }),
    ]);
    expect(response.body).not.toContain(PASSWORD);
  });

  it('shows one row for a player who is online and banned', async () => {
    const h = await createHarness();
    writeBans(h, `${GUID_ONE} -1 x\n`);

    const body = await list(h);

    expect(body.rows.filter(row => row.guid === GUID_ONE)).toEqual([
      expect.objectContaining({ online: true, ban: expect.objectContaining({ reason: 'x' }) }),
    ]);
    expect(body.rows).toHaveLength(2);
  });

  it('keeps whitelist rows for a stopped server', async () => {
    const h = await createHarness();
    fs.writeFileSync(h.whitelistPath, `${STEAM_ALICE} // Alice\n`);

    const body = await list(h, STOPPED_ID);

    expect(body).toMatchObject({ available: false, reason: 'not-running' });
    expect(body.rows).toEqual([expect.objectContaining({ guid: ALICE_GUID, online: false })]);
    expect(h.players.sessions).toHaveLength(0);
  });

  it('answers 200 with the reason when RCON rejects the password', async () => {
    const h = await createHarness();
    h.players.loginResult = { ok: false, error: 'login_failed', message: 'rejected' };

    const response = await get(h);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ available: false, reason: 'login-failed', rows: [] });
  });

  it('records the Steam64 from the log without RCON and merges it into the row', async () => {
    const h = await createHarness();
    h.db.db.update(servers).set({ rconPassword: '' }).where(eq(servers.id, RUNNING_ID)).run();
    writeRpt(h);

    await h.app.playerTracker.tick();

    expect((await list(h)).rows).toEqual([
      expect.objectContaining({
        key: ALICE_GUID,
        name: 'Alice',
        steam64: STEAM_ALICE,
        uid: ALICE_UID,
        guid: ALICE_GUID,
        ip: null,
        online: false,
        lastSeenAt: expect.any(String),
      }),
    ]);
  });

  it('records online players in the background without an open page', async () => {
    const h = await createHarness();

    for (let round = 0; round < 5; round += 1) await h.app.playerTracker.tick();

    expect(h.players.commands).toEqual(['players']);
    expect(h.app.playerRoster.list(RUNNING_ID).map(player => player.name)).toEqual([
      'Survivor One',
    ]);
  });

  it('starts tracking once the server listens', async () => {
    const h = await createHarness();
    const start = vi.spyOn(h.app.playerTracker, 'start');
    expect(start).not.toHaveBeenCalled();

    await h.app.listen({ port: 0, host: '127.0.0.1' });

    expect(start).toHaveBeenCalledOnce();
  });

  const refusals = [
    { who: 'no session', role: null, id: RUNNING_ID, status: 401 },
    { who: 'a non-admin', role: 'setup', id: RUNNING_ID, status: 403 },
    { who: 'a malformed id', role: 'admin', id: 'not-a-uuid', status: 400 },
  ] as const;
  const errorCodes = {
    401: undefined,
    403: 'AUTH_FORBIDDEN_ADMIN_REQUIRED',
    400: 'VALIDATION_FAILED',
  };

  it.each(refusals)('refuses $who without RCON traffic', async ({ role, id, status }) => {
    const errorCode = errorCodes[status];
    const h = await createHarness();
    const token = role && signSession(h.app, { sub: `${role}-id`, role }).accessToken;

    const response = await get(h, id, token);

    expect(response.statusCode).toBe(status);
    if (errorCode) {
      expect(apiErrorResponseSchema.parse(response.json()).errorCode).toBe(errorCode);
    }
    expect(h.players.sessions).toHaveLength(0);
  });
});

describe('the held player session across server events', () => {
  async function holding() {
    const h = await createHarness();
    await get(h);
    expect(h.players.open).toBe(1);
    return h;
  }

  it('is released when the server is force-stopped, and the players stay stored', async () => {
    const h = await holding();

    expect((await post(h, 'force-stop')).statusCode).toBe(200);

    expect(h.players.open).toBe(0);
    const stopped = await list(h);
    expect(stopped).toMatchObject({ available: false, reason: 'not-running' });
    expect(stopped.rows).toEqual([
      expect.objectContaining({ guid: GUID_ONE, name: 'Survivor One', online: false, slot: null }),
    ]);
    expect(h.players.sessions).toHaveLength(1);
  });

  it.each(['stop', 'restart'])('lets a graceful %s work and is then released', async action => {
    const h = await holding();

    const response = await post(h, action);

    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe('stopping');
    expect(h.stopRcon.commands).toEqual(['#shutdown']);
    expect(h.players.commands).toEqual(['players']);
    expect(h.players.open).toBe(0);
  });

  it('stays while a delayed stop warns and is cancelled, both over their own sessions', async () => {
    const h = await holding();

    expect((await post(h, 'stop', { delaySec: 300, message: 'Soon' })).statusCode).toBe(200);
    expect((await post(h, 'stop/cancel')).statusCode).toBe(200);

    expect(h.stopRcon.commands[0]).toBe('say -1 Soon');
    expect(h.players.commands).toEqual(['players']);
    expect(h.players.open).toBe(1);
  });

  it('is released when Aegis shuts down', async () => {
    const h = await holding();

    await h.app.close();

    expect(h.players.open).toBe(0);
  });

  it('logs in with the new settings once a stopped server was changed and runs again', async () => {
    const h = await holding();
    await post(h, 'force-stop');
    h.db.db
      .update(servers)
      .set({ rconPort: 2999, status: 'running' })
      .where(eq(servers.id, RUNNING_ID))
      .run();

    await get(h);

    expect(h.players.sessions).toHaveLength(2);
    expect(h.players.sessions[1]?.target.port).toBe(2999);
  });
});
