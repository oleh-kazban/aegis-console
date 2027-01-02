import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpClient, ValidationError } from '../http-client';

import { createServersEndpoint } from './servers';

const SERVER_ID = '123e4567-e89b-12d3-a456-426614174000';
const BASE = `https://test-server/api/v1/servers/${SERVER_ID}`;
const GUID = '0123456789abcdef0123456789abcdef';
const STEAM = '76561198000000001';
const UID = 'ab//efgHiJkLmNoPqRsTuVwXyZ01234567+9/bcdef0=';

const servers = createServersEndpoint(new HttpClient({ baseUrl: 'https://test-server' }));

const answer = (body: unknown, status = 200) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

const sent = (spy: ReturnType<typeof answer>) => {
  const [url, init] = spy.mock.calls[0] ?? [];
  return { url, method: init?.method, body: init?.body && JSON.parse(String(init.body)) };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('players endpoints', () => {
  const list = {
    available: false,
    reason: 'not-running',
    rows: [],
    bansAvailable: true,
    whitelistAvailable: false,
    whitelistEnabled: null,
  };

  it('fetches and validates the merged rows', async () => {
    const spy = answer(list);

    await expect(servers.getPlayers(SERVER_ID)).resolves.toEqual(list);
    expect(sent(spy)).toMatchObject({ url: `${BASE}/players`, method: 'GET' });
  });

  it('rejects a payload with an unknown reason', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    answer({ ...list, reason: 'asleep' });

    await expect(servers.getPlayers(SERVER_ID)).rejects.toBeInstanceOf(ValidationError);
  });

  it('posts a message to all players', async () => {
    const spy = answer({ sent: true });

    await expect(servers.broadcast(SERVER_ID, { message: 'Hi' })).resolves.toEqual({ sent: true });
    expect(sent(spy)).toEqual({
      url: `${BASE}/broadcast`,
      method: 'POST',
      body: { message: 'Hi' },
    });
  });

  it('sends the GUID it showed with a kick', async () => {
    const spy = answer({ kicked: true, slot: 2, reason: '' });

    await servers.kickPlayer(SERVER_ID, 2, { guid: GUID });

    expect(sent(spy)).toEqual({
      url: `${BASE}/players/2/kick`,
      method: 'POST',
      body: { guid: GUID },
    });
  });

  it('sends the GUID and duration with a slot ban', async () => {
    const spy = answer({ banned: true, slot: 2, durationMinutes: 60, reason: '' });

    await servers.banPlayer(SERVER_ID, 2, { guid: GUID, durationMinutes: 60 });

    expect(sent(spy)).toEqual({
      url: `${BASE}/players/2/ban`,
      method: 'POST',
      body: { guid: GUID, durationMinutes: 60 },
    });
  });

  it('adds a ban and returns the reload result', async () => {
    const ban = { target: GUID, targetType: 'guid', expiresAt: null, reason: '' };
    const spy = answer({ ban, reload: 'not-reloaded' }, 201);

    await expect(servers.addBan(SERVER_ID, { target: GUID, durationMinutes: 0 })).resolves.toEqual({
      ban,
      reload: 'not-reloaded',
    });
    expect(sent(spy)).toMatchObject({ url: `${BASE}/bans`, method: 'POST' });
  });

  it('lifts a ban by its encoded target', async () => {
    const spy = answer({ removed: true, target: '203.0.113.7', reload: 'reloaded' });

    await servers.removeBan(SERVER_ID, '203.0.113.7');

    expect(sent(spy)).toMatchObject({ url: `${BASE}/bans/203.0.113.7`, method: 'DELETE' });
  });

  it('adds whitelist entries', async () => {
    const spy = answer({ added: [], skipped: [STEAM] }, 201);

    await servers.addWhitelistEntries(SERVER_ID, { entries: [{ id: STEAM }] });

    expect(sent(spy)).toEqual({
      url: `${BASE}/whitelist`,
      method: 'POST',
      body: { entries: [{ id: STEAM }] },
    });
  });

  it('encodes a UID that holds slashes into one path segment', async () => {
    const spy = answer({ removed: true, playerId: UID });

    await servers.removeWhitelistEntry(SERVER_ID, UID);

    expect(sent(spy)).toMatchObject({
      url: `${BASE}/whitelist/${encodeURIComponent(UID)}`,
      method: 'DELETE',
    });
  });
});
