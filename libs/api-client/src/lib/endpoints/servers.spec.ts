import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EMPTY_LAUNCH_OPTIONS, type ValidateServerPathsResponseDto } from '@aegis/api-contracts';

import { ApiError, HttpClient, ValidationError } from '../http-client';

import { createServersEndpoint } from './servers';

describe('Servers Endpoint', () => {
  let client: HttpClient;
  let servers: ReturnType<typeof createServersEndpoint>;
  const validUuid = '123e4567-e89b-12d3-a456-426614174000';

  beforeEach(() => {
    client = new HttpClient({ baseUrl: 'https://test-server' });
    servers = createServersEndpoint(client);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const serverDetailDefaults = {
    maxPlayers: 60,
    rconIp: '127.0.0.1',
    publicAddress: null,
    playerMessageLanguage: 'en-US',
    playerWarningMinutes: [30, 20, 15, 10, 5, 4, 3, 2],
    rconPassword: null,
    hostTimeZone: 'UTC',
  };

  it('lists servers and parses response', async () => {
    const mockList = [
      {
        id: validUuid,
        name: 'DayZ (Local)',
        description: null,
        status: 'stopped',
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
        isDefault: true,
        lastExit: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(mockList), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const result = await servers.list();
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('DayZ (Local)');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://test-server/api/v1/servers',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('gets server detail by id', async () => {
    const mockDetail = {
      id: validUuid,
      name: 'DayZ (Local)',
      description: null,
      status: 'stopped',
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      isDefault: true,
      installPath: 'C:\\DayZServer',
      profilePath: 'C:\\DayZServer\\profiles',
      missionPath: 'mpmissions\\dayzOffline.chernarusplus',
      launchOptions: EMPTY_LAUNCH_OPTIONS,
      runtime: null,
      pendingStop: null,
      restartRequested: false,
      lastExit: null,
      ...serverDetailDefaults,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(mockDetail), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const result = await servers.get(validUuid);
    expect(result.id).toBe(validUuid);
    expect(result.installPath).toBe('C:\\DayZServer');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      `https://test-server/api/v1/servers/${validUuid}`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('creates new server', async () => {
    const createDto = {
      name: 'New Server',
      installPath: '/opt/dayz',
      profilePath: '/opt/dayz/profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
    };

    const mockDetail = {
      id: validUuid,
      ...createDto,
      description: null,
      status: 'stopped',
      isDefault: false,
      launchOptions: EMPTY_LAUNCH_OPTIONS,
      runtime: null,
      pendingStop: null,
      restartRequested: false,
      lastExit: null,
      ...serverDetailDefaults,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      warnings: [],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(mockDetail), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const result = await servers.create(createDto);
    expect(result.id).toBe(validUuid);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://test-server/api/v1/servers',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(createDto) }),
    );
  });

  describe('create warnings', () => {
    const createDto = {
      name: 'New Server',
      installPath: '/definitely/not/here',
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
    };
    const detail = {
      id: validUuid,
      ...createDto,
      description: null,
      status: 'stopped',
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      isDefault: false,
      launchOptions: EMPTY_LAUNCH_OPTIONS,
      runtime: null,
      pendingStop: null,
      restartRequested: false,
      lastExit: null,
      ...serverDetailDefaults,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const respond = (body: unknown) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify(body), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );

    it('returns the warnings from the create response', async () => {
      const warning = { code: 'INSTALL_PATH_MISSING', message: 'The folder does not exist yet.' };
      respond({ ...detail, warnings: [warning] });

      const result = await servers.create(createDto);

      expect(result.warnings).toEqual([warning]);
    });

    it('returns an empty warnings list', async () => {
      respond({ ...detail, warnings: [] });

      await expect(servers.create(createDto)).resolves.toMatchObject({ warnings: [] });
    });

    it('throws ValidationError when the response has no warnings list', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      respond(detail);

      await expect(servers.create(createDto)).rejects.toBeInstanceOf(ValidationError);
    });

    it('throws ValidationError for an unknown warning code', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      respond({ ...detail, warnings: [{ code: 'OTHER', message: 'x' }] });

      await expect(servers.create(createDto)).rejects.toBeInstanceOf(ValidationError);
    });
  });

  it('updates an existing server', async () => {
    const updateDto = { name: 'Updated Name' };
    const mockDetail = {
      id: validUuid,
      name: 'Updated Name',
      description: null,
      status: 'stopped',
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      isDefault: true,
      installPath: '/opt/dayz',
      profilePath: '/opt/dayz/profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      launchOptions: EMPTY_LAUNCH_OPTIONS,
      runtime: null,
      pendingStop: null,
      restartRequested: false,
      lastExit: null,
      ...serverDetailDefaults,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(mockDetail), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const result = await servers.update(validUuid, updateDto);
    expect(result.name).toBe('Updated Name');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      `https://test-server/api/v1/servers/${validUuid}`,
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify(updateDto) }),
    );
  });

  it('deletes a server', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const result = await servers.delete(validUuid);
    expect(result.success).toBe(true);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      `https://test-server/api/v1/servers/${validUuid}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  describe('getQuery', () => {
    it('fetches and validates the live query state', async () => {
      const unavailable = { available: false, reason: 'not-running' };
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(unavailable), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      expect(await servers.getQuery(validUuid)).toEqual(unavailable);
      expect(fetchSpy).toHaveBeenCalledWith(
        `https://test-server/api/v1/servers/${validUuid}/query`,
        expect.objectContaining({ method: 'GET' }),
      );
    });

    it('rejects a payload with an unknown reason', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ available: false, reason: 'asleep' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      await expect(servers.getQuery(validUuid)).rejects.toBeInstanceOf(ValidationError);
    });
  });

  describe('getPlayers', () => {
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    it('fetches and validates the connected players', async () => {
      const list = {
        available: true,
        queriedAt: '2026-12-12T10:00:00.000Z',
        players: [{ slot: 0, name: 'One', guid: null, ip: '192.0.2.10', ping: null, lobby: true }],
      };
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(list));

      expect(await servers.getPlayers(validUuid)).toEqual(list);
      expect(fetchSpy).toHaveBeenCalledWith(
        `https://test-server/api/v1/servers/${validUuid}/players`,
        expect.objectContaining({ method: 'GET' }),
      );
    });

    it('rejects a payload with an unknown reason', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        json({ available: false, reason: 'asleep' }),
      );

      await expect(servers.getPlayers(validUuid)).rejects.toBeInstanceOf(ValidationError);
    });
  });

  describe('getTelemetry', () => {
    it('fetches and validates the latest samples', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ samples: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      expect(await servers.getTelemetry(validUuid)).toEqual({ samples: [] });
      expect(fetchSpy).toHaveBeenCalledWith(
        `https://test-server/api/v1/servers/${validUuid}/telemetry`,
        expect.objectContaining({ method: 'GET' }),
      );
    });

    it('rejects a sample without a host reading', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const bad = { at: '2026-12-12T10:00:00.000Z', process: { cpuPercent: 1, memoryBytes: 1 } };
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ samples: [bad] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      await expect(servers.getTelemetry(validUuid)).rejects.toBeInstanceOf(ValidationError);
    });
  });

  describe('getLaunchCommand', () => {
    it('fetches and validates the compiled launch command preview', async () => {
      const mockResponse = {
        serverId: validUuid,
        platform: 'linux',
        editLock: null,
        mods: { modFolders: ['@CF'], serverModFolders: [], missingFolderCount: 0 },
        command: {
          ready: true,
          executable: '/opt/dayz/DayZServer',
          cwd: '/opt/dayz',
          args: ['-config=serverDZ.cfg', '-mod=@CF'],
          commandLine: '/opt/dayz/DayZServer -config=serverDZ.cfg -mod=@CF',
          segments: [
            { arg: '-config=serverDZ.cfg', source: 'managed' },
            { arg: '-mod=@CF', source: 'mods' },
          ],
          issues: [],
        },
      };
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(mockResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const result = await servers.getLaunchCommand(validUuid);

      expect(result).toEqual(mockResponse);
      expect(fetchSpy).toHaveBeenCalledWith(
        `https://test-server/api/v1/servers/${validUuid}/launch-command`,
        expect.objectContaining({ method: 'GET' }),
      );
    });

    it('rejects a malformed preview payload', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ serverId: validUuid, platform: 'darwin' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      await expect(servers.getLaunchCommand(validUuid)).rejects.toBeInstanceOf(ValidationError);
    });
  });

  describe('validatePaths', () => {
    const buildValidationResponse = (): ValidateServerPathsResponseDto => ({
      serverId: validUuid,
      valid: true,
      platform: 'linux',
      checkedAt: new Date().toISOString(),
      writesProbeFile: true,
      paths: {
        installPath: {
          target: 'installPath',
          configuredPath: '/opt/dayz',
          resolvedPath: '/opt/dayz',
          status: 'valid',
          exists: true,
          isDirectory: true,
          executablePath: '/opt/dayz/DayZServer',
          executablePresent: true,
          executableRunnable: true,
        },
        profilePath: {
          target: 'profilePath',
          configuredPath: 'profiles',
          resolvedPath: '/opt/dayz/profiles',
          status: 'valid',
          exists: true,
          isDirectory: true,
          writable: true,
        },
        battleyePath: {
          target: 'battleyePath',
          configuredPath: '/opt/dayz/profiles/BattlEye',
          resolvedPath: '/opt/dayz/profiles/BattlEye',
          status: 'valid',
          exists: true,
          isDirectory: true,
          writable: true,
        },
        missionPath: {
          target: 'missionPath',
          configuredPath: 'mpmissions/dayzOffline.chernarusplus',
          resolvedPath: '/opt/dayz/mpmissions/dayzOffline.chernarusplus',
          status: 'valid',
          exists: true,
          isDirectory: true,
          hasInitScript: true,
          hasEconomyDb: true,
        },
      },
      discoveredMissions: [
        {
          name: 'dayzOffline.chernarusplus',
          relativePath: 'mpmissions/dayzOffline.chernarusplus',
          resolvedPath: '/opt/dayz/mpmissions/dayzOffline.chernarusplus',
          hasInitScript: true,
          hasEconomyDb: true,
        },
      ],
      issues: [],
    });

    it('validates persisted server paths when optional dto is omitted', async () => {
      const mockResponse = buildValidationResponse();
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify(mockResponse), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );

      const result = await servers.validatePaths(validUuid);

      expect(result).toEqual(mockResponse);
      expect(fetchSpy).toHaveBeenCalledWith(
        `https://test-server/api/v1/servers/${validUuid}/validate-paths`,
        expect.objectContaining({ method: 'POST', body: undefined }),
      );
      const [, requestInit] = fetchSpy.mock.calls[0];
      expect((requestInit?.headers as Record<string, string>)['Content-Type']).toBeUndefined();
    });

    it('sends JSON draft path overrides when dto is supplied', async () => {
      const mockResponse = buildValidationResponse();
      const overrides = {
        installPath: '/opt/dayz-staging',
        missionPath: 'dayzOffline.enoch',
      };
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify(mockResponse), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );

      const result = await servers.validatePaths(validUuid, overrides);

      expect(result).toEqual(mockResponse);
      expect(fetchSpy).toHaveBeenCalledWith(
        `https://test-server/api/v1/servers/${validUuid}/validate-paths`,
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify(overrides),
          headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        }),
      );
    });

    it('throws ValidationError when response payload violates validateServerPathsResponseSchema', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const invalidPayload = {
        ...buildValidationResponse(),
        serverId: 'not-a-uuid',
      };

      vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify(invalidPayload), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );

      await expect(servers.validatePaths(validUuid)).rejects.toBeInstanceOf(ValidationError);
    });

    it('throws ApiError with errorCode when backend returns 403 or 400 error envelope', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              statusCode: 403,
              error: 'Forbidden',
              errorCode: 'AUTH_FORBIDDEN_ADMIN_REQUIRED',
              message: 'Admin role required',
            }),
            {
              status: 403,
              headers: { 'Content-Type': 'application/json' },
            },
          ),
        ),
      );

      await expect(servers.validatePaths(validUuid)).rejects.toMatchObject({
        name: 'ApiError',
        status: 403,
        errorCode: 'AUTH_FORBIDDEN_ADMIN_REQUIRED',
      });
      await expect(servers.validatePaths(validUuid)).rejects.toBeInstanceOf(ApiError);
    });
  });

  describe('lifecycle actions', () => {
    const detail = (status: string, runtime: { pid: number; startedAt: string } | null) => ({
      id: validUuid,
      name: 'DayZ (Local)',
      description: null,
      status,
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      isDefault: true,
      installPath: '/opt/dayz',
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      launchOptions: EMPTY_LAUNCH_OPTIONS,
      runtime,
      pendingStop: null,
      restartRequested: false,
      lastExit: null,
      ...serverDetailDefaults,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const respondWith = (body: unknown) =>
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    it.each([
      ['start', 'start', detail('starting', { pid: 4242, startedAt: new Date().toISOString() })],
      ['forceStop', 'force-stop', detail('stopped', null)],
      ['cancelStop', 'stop/cancel', detail('running', null)],
      ['restart', 'restart', detail('stopping', null)],
    ] as const)('%s posts to /%s and parses the server detail', async (method, path, body) => {
      respondWith(body);

      const result = await servers[method](validUuid);

      expect(result.status).toBe(body.status);
      expect(globalThis.fetch).toHaveBeenCalledWith(
        `https://test-server/api/v1/servers/${validUuid}/${path}`,
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  it('stop sends the optional delay body and parses the server detail', async () => {
    const body = {
      id: validUuid,
      name: 'DayZ (Local)',
      description: null,
      status: 'running',
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      isDefault: true,
      installPath: '/opt/dayz',
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      launchOptions: EMPTY_LAUNCH_OPTIONS,
      runtime: null,
      pendingStop: {
        executeAt: '2026-11-17T18:05:00.000Z',
        requestedAt: '2026-11-17T18:00:00.000Z',
      },
      restartRequested: false,
      lastExit: null,
      ...serverDetailDefaults,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const result = await servers.stop(validUuid, { delaySec: 300, message: 'Restart soon' });

    expect(result.pendingStop?.executeAt).toBe('2026-11-17T18:05:00.000Z');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      `https://test-server/api/v1/servers/${validUuid}/stop`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ delaySec: 300, message: 'Restart soon' }),
      }),
    );
  });

  it('gets the tail of a server log (DSM-00206)', async () => {
    const body = {
      kind: 'rpt',
      file: { name: 'x.RPT', size: 6, modifiedAt: '2026-11-17T10:00:00.000Z' },
      lines: ['hello'],
      offset: 6,
      truncated: false,
      firstLineNumber: 1,
      totalLines: 1,
      live: true,
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(servers.getLog(validUuid, 'rpt')).resolves.toEqual(body);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      `https://test-server/api/v1/servers/${validUuid}/logs/rpt`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('no longer exposes the removed serverDZ.cfg sync-config call', () => {
    expect(servers).not.toHaveProperty('syncConfig');
  });
});
