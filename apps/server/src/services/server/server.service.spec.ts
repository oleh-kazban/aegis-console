import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createServerSchema,
  DEFAULT_LAUNCH_OPTIONS,
  SERVER_CONFIG_MAX_BYTES,
  updateServerSchema,
  type ValidateServerPathsResponseDto,
} from '@aegis/api-contracts';
import { type DatabaseInstance, initDatabase, type Server, servers } from '@aegis/database';

import { ServiceError } from '../service-error';

import { getBattlEyeConfigFilename } from './battleye-config.service';
import { ServerService } from './server.service';
import { resolveInstallRoot, writeServerDzQueryPort } from './server-dz-config.service';
import { validateLexicalCandidate } from './server-path-safety';

vi.mock('./server-dz-config.service', async importOriginal => {
  const actual = await importOriginal<typeof import('./server-dz-config.service')>();
  return { ...actual, resolveInstallRoot: vi.fn(actual.resolveInstallRoot) };
});

vi.mock('./server-path-safety', async importOriginal => {
  const actual = await importOriginal<typeof import('./server-path-safety')>();
  return { ...actual, validateLexicalCandidate: vi.fn(actual.validateLexicalCandidate) };
});

const VAULT_KEY_HEX = 'a1'.repeat(32);
const RCON = ['Svc', 'Rcon', '12'].join('!');

function catchServiceError(action: () => unknown): ServiceError {
  try {
    action();
  } catch (err) {
    if (err instanceof ServiceError) return err;
    throw err;
  }
  throw new Error('Expected a ServiceError, nothing was thrown');
}

describe('ServerService', () => {
  let dbInstance: DatabaseInstance;
  let service: ServerService;
  let tempRoot: string;
  let savedDsmKey: string | undefined;
  let savedSteamKey: string | undefined;
  let inspect: ReturnType<typeof vi.fn>;
  const logger = { warn: vi.fn() };

  const rowOf = (id: string) =>
    dbInstance.db.select().from(servers).where(eq(servers.id, id)).get();

  const seed = (overrides: Partial<typeof servers.$inferInsert> & { id: string; name: string }) => {
    const now = new Date();
    dbInstance.db
      .insert(servers)
      .values({
        status: 'stopped',
        isDefault: false,
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
        rconPassword: null,
        installPath: path.join(tempRoot, 'seeded'),
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        createdAt: now,
        updatedAt: now,
        ...overrides,
      })
      .run();
    return rowOf(overrides.id) as Server;
  };

  const ID_A = '11111111-1111-4111-a111-111111111111';
  const ID_B = '22222222-2222-4222-a222-222222222222';
  const ID_C = '33333333-3333-4333-a333-333333333333';

  const createInput = (overrides: Record<string, unknown> = {}) =>
    createServerSchema.parse({
      name: 'New Server',
      installPath: path.join(tempRoot, 'not-installed'),
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      gamePort: 2402,
      rconPort: 2410,
      ...overrides,
    });

  const makeInstall = (cfg?: string) => {
    const installDir = fs.mkdtempSync(path.join(tempRoot, 'install-'));
    fs.mkdirSync(path.join(installDir, 'mpmissions', 'dayzOffline.chernarusplus'), {
      recursive: true,
    });
    if (cfg !== undefined) fs.writeFileSync(path.join(installDir, 'serverDZ.cfg'), cfg);
    return installDir;
  };

  beforeAll(() => {
    savedDsmKey = process.env.DSM_VAULT_KEY;
    savedSteamKey = process.env.STEAM_VAULT_KEY;
    delete process.env.STEAM_VAULT_KEY;
    process.env.DSM_VAULT_KEY = VAULT_KEY_HEX;
    tempRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-server-service-')));
  });

  afterAll(() => {
    if (savedDsmKey === undefined) delete process.env.DSM_VAULT_KEY;
    else process.env.DSM_VAULT_KEY = savedDsmKey;
    if (savedSteamKey !== undefined) process.env.STEAM_VAULT_KEY = savedSteamKey;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    dbInstance = initDatabase({ dbPath: ':memory:' });
    inspect = vi.fn();
    service = new ServerService({
      db: dbInstance.db,
      sqlite: dbInstance.sqlite,
      backupRootDir: path.join(tempRoot, 'backups'),
      platform: process.platform,
      inspector: { inspect },
    });
    logger.warn.mockClear();
  });

  afterEach(() => {
    dbInstance.close();
  });

  describe('list and get', () => {
    it('lists every stored server', () => {
      seed({ id: ID_A, name: 'A' });
      seed({ id: ID_B, name: 'B', gamePort: 2402, queryPort: 27017, rconPort: 2410 });

      expect(
        service
          .list()
          .map(s => s.id)
          .sort(),
      ).toEqual([ID_A, ID_B]);
    });

    it('returns an empty list when there are no servers', () => {
      expect(service.list()).toEqual([]);
    });

    it('gets a server by id and returns undefined for an unknown id', () => {
      seed({ id: ID_A, name: 'A' });

      expect(service.get(ID_A)?.name).toBe('A');
      expect(service.get(ID_B)).toBeUndefined();
    });
  });

  describe('create', () => {
    it('stores a stopped server with the documented defaults when nothing is on disk', () => {
      const { server, warnings } = service.create(createInput(), logger);

      expect(server).toMatchObject({
        name: 'New Server',
        status: 'stopped',
        profilePath: 'profiles',
        missionPath: 'mpmissions/dayzOffline.chernarusplus',
        maxPlayers: 60,
        isDefault: false,
        gamePort: 2402,
        rconPort: 2410,
      });
      expect(server.launchOptions).toEqual(DEFAULT_LAUNCH_OPTIONS);
      expect(rowOf(server.id)).toBeDefined();
      expect(warnings.map(w => w.code)).toEqual(['INSTALL_PATH_MISSING']);
    });

    it('picks the first free query port from 27016, skipping ports held by other servers and the request', () => {
      seed({ id: ID_A, name: 'A', gamePort: 2302, queryPort: 27016, rconPort: 2310 });
      seed({ id: ID_B, name: 'B', gamePort: 27017, queryPort: 27999, rconPort: 2311 });

      const { server } = service.create(createInput({ gamePort: 27018, rconPort: 27019 }), logger);

      expect(server.queryPort).toBe(27020);
    });

    it('uses the lowest free query port 27016 on an empty database', () => {
      const { server } = service.create(createInput(), logger);

      expect(server.queryPort).toBe(27016);
    });

    it('adopts query port, max players and mission from an existing serverDZ.cfg', () => {
      const installDir = makeInstall(
        'maxPlayers = 42;\nsteamQueryPort = 27055;\nclass Missions { class DayZ { template = "dayzOffline.enoch"; }; };\n',
      );
      const input = createServerSchema.parse({
        name: 'Disk Server',
        installPath: installDir,
        gamePort: 2402,
        rconPort: 2410,
      });

      const { server } = service.create(input, logger);

      expect(server).toMatchObject({
        queryPort: 27055,
        maxPlayers: 42,
        missionPath: 'mpmissions/dayzOffline.enoch',
        profilePath: 'profiles',
      });
    });

    it('prefers explicit values over the serverDZ.cfg values', () => {
      const installDir = makeInstall('maxPlayers = 42;\nsteamQueryPort = 27055;\n');

      const { server } = service.create(
        createInput({
          installPath: installDir,
          queryPort: 27060,
          maxPlayers: 99,
          missionPath: 'mpmissions/custom.map',
        }),
        logger,
      );

      expect(server).toMatchObject({
        queryPort: 27060,
        maxPlayers: 99,
        missionPath: 'mpmissions/custom.map',
      });
    });

    it('falls back to the first discovered mission folder when serverDZ.cfg is absent', () => {
      const installDir = makeInstall();
      const mission = path.join(installDir, 'mpmissions', 'alpha.sakhal');
      fs.mkdirSync(mission, { recursive: true });
      fs.writeFileSync(path.join(mission, 'init.c'), 'void main() {}');
      const input = createServerSchema.parse({
        name: 'Discovered',
        installPath: installDir,
        gamePort: 2402,
        rconPort: 2410,
      });

      const { server } = service.create(input, logger);

      expect(server.missionPath).toBe('mpmissions/alpha.sakhal');
    });

    it('refuses a relative install path with 400 and an installPath field error, storing nothing', () => {
      const err = catchServiceError(() =>
        service.create(createInput({ installPath: 'relative/install' }), logger),
      );

      expect(err.statusCode).toBe(400);
      expect(err.errorCode).toBe('VALIDATION_FAILED');
      expect(err.fieldErrors?.installPath?.code).toBe('VALIDATION_FAILED');
      expect(service.list()).toHaveLength(0);
    });

    it('refuses a duplicate name with 409 SERVER_NAME_CONFLICT and a name field error', () => {
      seed({ id: ID_A, name: 'Taken' });

      const err = catchServiceError(() => service.create(createInput({ name: 'Taken' }), logger));

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('SERVER_NAME_CONFLICT');
      expect(err.params).toEqual({ name: 'Taken' });
      expect(err.fieldErrors?.name).toEqual({
        code: 'SERVER_NAME_CONFLICT',
        message: "Server with name 'Taken' already exists",
        params: { name: 'Taken' },
      });
      expect(service.list()).toHaveLength(1);
    });

    it('refuses a port held by another server with 409 SERVER_PORT_COLLISION and a field error per port', () => {
      seed({ id: ID_A, name: 'A', gamePort: 2302, queryPort: 27016, rconPort: 2310 });

      const err = catchServiceError(() =>
        service.create(createInput({ gamePort: 2302, queryPort: 27050, rconPort: 2310 }), logger),
      );

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('SERVER_PORT_COLLISION');
      expect(err.params).toEqual({ port: 2302, occupiedBy: 'A', occupiedById: ID_A });
      expect(Object.keys(err.fieldErrors ?? {}).sort()).toEqual(['gamePort', 'rconPort']);
      expect(err.fieldErrors?.gamePort?.code).toBe('SERVER_PORT_COLLISION');
      expect(service.list()).toHaveLength(1);
    });

    it('reports the name conflict as the primary error when name and ports conflict together', () => {
      seed({ id: ID_A, name: 'A', gamePort: 2302, queryPort: 27016, rconPort: 2310 });

      const err = catchServiceError(() =>
        service.create(
          createInput({ name: 'A', gamePort: 2302, queryPort: 27016, rconPort: 2310 }),
          logger,
        ),
      );

      expect(err.errorCode).toBe('SERVER_NAME_CONFLICT');
      expect(Object.keys(err.fieldErrors ?? {}).sort()).toEqual([
        'gamePort',
        'name',
        'queryPort',
        'rconPort',
      ]);
    });

    it('refuses a serverDZ.cfg query port that equals the requested game port with a queryPort field error', () => {
      const installDir = makeInstall('steamQueryPort = 2402;\n');

      const err = catchServiceError(() =>
        service.create(createInput({ installPath: installDir }), logger),
      );

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('SERVER_PORT_COLLISION');
      expect(err.fieldErrors?.queryPort?.code).toBe('QUERY_PORT_CFG_NOT_DISTINCT');
      expect(err.fieldErrors?.queryPort?.params).toEqual({ port: 2402 });
      expect(service.list()).toHaveLength(0);
    });

    it('refuses a serverDZ.cfg query port held by another server', () => {
      seed({ id: ID_A, name: 'A', gamePort: 2302, queryPort: 27055, rconPort: 2310 });
      const installDir = makeInstall('steamQueryPort = 27055;\n');

      const err = catchServiceError(() =>
        service.create(createInput({ installPath: installDir }), logger),
      );

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('SERVER_PORT_COLLISION');
      expect(err.fieldErrors?.queryPort?.params).toEqual({
        port: 27055,
        occupiedBy: 'A',
        occupiedById: ID_A,
      });
    });

    it('makes the new server the only default when isDefault is true', () => {
      seed({ id: ID_A, name: 'A', isDefault: true });

      const { server } = service.create(createInput({ isDefault: true }), logger);

      expect(server.isDefault).toBe(true);
      expect(rowOf(ID_A)?.isDefault).toBe(false);
    });

    it('keeps the current default when the new server is not default', () => {
      seed({ id: ID_A, name: 'A', isDefault: true });

      service.create(createInput(), logger);

      expect(rowOf(ID_A)?.isDefault).toBe(true);
    });

    it('keeps the current default when a default creation fails on a conflict', () => {
      seed({ id: ID_A, name: 'A', isDefault: true });

      catchServiceError(() => service.create(createInput({ name: 'A', isDefault: true }), logger));

      expect(rowOf(ID_A)?.isDefault).toBe(true);
    });

    it('stores the RCON password encrypted and writes the BattlEye config', () => {
      const installDir = makeInstall();

      const { server } = service.create(
        createInput({ installPath: installDir, rconPassword: RCON }),
        logger,
      );

      const row = rowOf(server.id) as Server;
      expect(row.rconPassword).toBeNull();
      expect(row.rconPasswordEncrypted).toBeTruthy();
      expect(JSON.stringify(row)).not.toContain(RCON);
      const bePath = path.join(
        installDir,
        'profiles',
        'BattlEye',
        getBattlEyeConfigFilename(process.platform),
      );
      expect(fs.readFileSync(bePath, 'utf8')).toContain(`RConPassword ${RCON}`);
    });

    it('does not provision BattlEye when no RCON password is given', () => {
      const installDir = makeInstall();

      const { server } = service.create(createInput({ installPath: installDir }), logger);

      expect(server.rconPassword).toBeNull();
      expect(server.rconPasswordEncrypted).toBeNull();
      expect(fs.existsSync(path.join(installDir, 'profiles'))).toBe(false);
    });
  });

  describe('update', () => {
    const seedPair = () => {
      const a = seed({
        id: ID_A,
        name: 'A',
        isDefault: true,
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
        createdAt: new Date(1000),
      });
      const b = seed({
        id: ID_B,
        name: 'B',
        gamePort: 2402,
        queryPort: 27017,
        rconPort: 2410,
        createdAt: new Date(2000),
      });
      return { a, b };
    };

    it('applies the given fields, keeps the rest and refreshes updatedAt', () => {
      const { b } = seedPair();

      const updated = service.update(
        b,
        updateServerSchema.parse({ description: 'new note', gamePort: 2404 }),
        logger,
      );

      expect(updated).toMatchObject({
        name: 'B',
        description: 'new note',
        gamePort: 2404,
        rconPort: 2410,
        queryPort: 27017,
        installPath: b.installPath,
      });
      expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(b.updatedAt.getTime());
      expect(rowOf(ID_B)?.gamePort).toBe(2404);
    });

    it('moves the default flag to the updated server', () => {
      const { b } = seedPair();

      const updated = service.update(b, updateServerSchema.parse({ isDefault: true }), logger);

      expect(updated.isDefault).toBe(true);
      expect(rowOf(ID_A)?.isDefault).toBe(false);
    });

    it('refuses a relative installPath with 400 and leaves the row unchanged', () => {
      const { b } = seedPair();

      const err = catchServiceError(() =>
        service.update(b, updateServerSchema.parse({ installPath: 'relative/install' }), logger),
      );

      expect(err.statusCode).toBe(400);
      expect(err.errorCode).toBe('VALIDATION_FAILED');
      expect(err.fieldErrors?.installPath).toBeDefined();
      expect(rowOf(ID_B)).toEqual(b);
    });

    it.each(['running', 'starting', 'stopping'] as const)(
      'refuses a changed port while the server is %s with SERVER_RUNNING_CONFIG_LOCKED',
      status => {
        const { b } = seedPair();
        dbInstance.db.update(servers).set({ status }).where(eq(servers.id, ID_B)).run();
        const active = rowOf(ID_B) as Server;

        const err = catchServiceError(() =>
          service.update(active, updateServerSchema.parse({ gamePort: 2502 }), logger),
        );

        expect(err.statusCode).toBe(409);
        expect(err.errorCode).toBe('SERVER_RUNNING_CONFIG_LOCKED');
        expect(err.params).toEqual({ id: ID_B, name: 'B', status });
        expect(rowOf(ID_B)?.gamePort).toBe(b.gamePort);
      },
    );

    it('refuses an RCON password, a rename and changed launch options on an active server', () => {
      seedPair();
      dbInstance.db.update(servers).set({ status: 'running' }).where(eq(servers.id, ID_B)).run();
      const active = rowOf(ID_B) as Server;

      for (const payload of [
        { rconPassword: 'NewSecret!99' },
        { name: 'Renamed' },
        { launchOptions: { ...DEFAULT_LAUNCH_OPTIONS, freezeCheck: true } },
      ]) {
        const err = catchServiceError(() =>
          service.update(active, updateServerSchema.parse(payload), logger),
        );
        expect(err.errorCode, JSON.stringify(payload)).toBe('SERVER_RUNNING_CONFIG_LOCKED');
      }
    });

    it('allows metadata and unchanged locked values on an active server', () => {
      seedPair();
      dbInstance.db.update(servers).set({ status: 'running' }).where(eq(servers.id, ID_B)).run();
      const active = rowOf(ID_B) as Server;

      const updated = service.update(
        active,
        updateServerSchema.parse({ name: 'B', gamePort: 2402, description: 'live note' }),
        logger,
      );

      expect(updated.description).toBe('live note');
    });

    it('applies the running guard before the distinct-ports check', () => {
      seedPair();
      dbInstance.db.update(servers).set({ status: 'running' }).where(eq(servers.id, ID_B)).run();
      const active = rowOf(ID_B) as Server;

      const err = catchServiceError(() =>
        service.update(active, updateServerSchema.parse({ gamePort: 27017 }), logger),
      );

      expect(err.errorCode).toBe('SERVER_RUNNING_CONFIG_LOCKED');
    });

    it('refuses a game port equal to the stored query port with SERVER_PORTS_NOT_DISTINCT', () => {
      const { b } = seedPair();

      const err = catchServiceError(() =>
        service.update(b, updateServerSchema.parse({ gamePort: 27017 }), logger),
      );

      expect(err.statusCode).toBe(400);
      expect(err.errorCode).toBe('SERVER_PORTS_NOT_DISTINCT');
      expect(err.fieldErrors?.gamePort).toEqual({
        code: 'PORTS_NOT_DISTINCT',
        message: 'Effective gamePort, queryPort, and rconPort must all be distinct',
      });
    });

    it('applies the distinct-ports check before the name and port conflict check', () => {
      const { b } = seedPair();

      const err = catchServiceError(() =>
        service.update(b, updateServerSchema.parse({ name: 'A', gamePort: 27017 }), logger),
      );

      expect(err.errorCode).toBe('SERVER_PORTS_NOT_DISTINCT');
    });

    it('refuses a rename to another server name with 409 and changes nothing', () => {
      const { b } = seedPair();

      const err = catchServiceError(() =>
        service.update(b, updateServerSchema.parse({ name: 'A', isDefault: true }), logger),
      );

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('SERVER_NAME_CONFLICT');
      expect(err.fieldErrors?.name?.code).toBe('SERVER_NAME_CONFLICT');
      expect(rowOf(ID_B)).toEqual(b);
      expect(rowOf(ID_A)?.isDefault).toBe(true);
    });

    it('allows saving the server under its own name', () => {
      const { b } = seedPair();

      const updated = service.update(b, updateServerSchema.parse({ name: 'B' }), logger);

      expect(updated.name).toBe('B');
    });

    it('refuses a port held by another server with 409 SERVER_PORT_COLLISION', () => {
      const { b } = seedPair();

      const err = catchServiceError(() =>
        service.update(b, updateServerSchema.parse({ gamePort: 2302 }), logger),
      );

      expect(err.statusCode).toBe(409);
      expect(err.errorCode).toBe('SERVER_PORT_COLLISION');
      expect(err.params).toEqual({ port: 2302, occupiedBy: 'A', occupiedById: ID_A });
      expect(rowOf(ID_B)?.gamePort).toBe(2402);
    });

    it('stores a new RCON password encrypted', () => {
      const { b } = seedPair();

      const updated = service.update(b, updateServerSchema.parse({ rconPassword: RCON }), logger);

      expect(updated.rconPassword).toBeNull();
      expect(updated.rconPasswordEncrypted).toBeTruthy();
      expect(JSON.stringify(updated)).not.toContain(RCON);
    });

    it('rewrites the BattlEye config only when RCON settings change', () => {
      const installDir = makeInstall();
      const created = service.create(
        createInput({ installPath: installDir, rconPassword: RCON }),
        logger,
      ).server;
      const bePath = path.join(
        installDir,
        'profiles',
        'BattlEye',
        getBattlEyeConfigFilename(process.platform),
      );

      fs.rmSync(bePath, { force: true });
      service.update(created, updateServerSchema.parse({ description: 'meta only' }), logger);
      expect(fs.existsSync(bePath)).toBe(false);

      service.update(
        rowOf(created.id) as Server,
        updateServerSchema.parse({ rconPort: 2420 }),
        logger,
      );
      expect(fs.readFileSync(bePath, 'utf8')).toContain('RConPort 2420');
    });
  });

  describe('remove', () => {
    it.each(['running', 'starting', 'stopping'] as const)(
      'refuses to delete a %s server with SERVER_RUNNING_DELETE_LOCKED',
      status => {
        seed({ id: ID_A, name: 'A', status });
        const existing = rowOf(ID_A) as Server;

        const err = catchServiceError(() => service.remove(existing));

        expect(err.statusCode).toBe(409);
        expect(err.errorCode).toBe('SERVER_RUNNING_DELETE_LOCKED');
        expect(err.params).toEqual({ id: ID_A, name: 'A', status });
        expect(rowOf(ID_A)).toBeDefined();
      },
    );

    it('deletes a failed server', () => {
      const existing = seed({ id: ID_A, name: 'A', status: 'failed' });

      service.remove(existing);

      expect(rowOf(ID_A)).toBeUndefined();
    });

    it('promotes the oldest remaining server by createdAt when the default is deleted', () => {
      const a = seed({ id: ID_A, name: 'A', isDefault: true, createdAt: new Date(3000) });
      seed({
        id: ID_B,
        name: 'B',
        gamePort: 2402,
        queryPort: 27017,
        rconPort: 2410,
        createdAt: new Date(2000),
      });
      seed({
        id: ID_C,
        name: 'C',
        gamePort: 2502,
        queryPort: 27018,
        rconPort: 2510,
        createdAt: new Date(1000),
      });

      service.remove(a);

      expect(rowOf(ID_C)?.isDefault).toBe(true);
      expect(rowOf(ID_B)?.isDefault).toBe(false);
    });

    it('leaves the default untouched when a non-default server is deleted', () => {
      seed({ id: ID_A, name: 'A', isDefault: true });
      const b = seed({
        id: ID_B,
        name: 'B',
        gamePort: 2402,
        queryPort: 27017,
        rconPort: 2410,
      });

      service.remove(b);

      expect(rowOf(ID_A)?.isDefault).toBe(true);
    });

    it('deletes the only server without error', () => {
      const a = seed({ id: ID_A, name: 'A', isDefault: true });

      service.remove(a);

      expect(service.list()).toEqual([]);
    });
  });

  describe('validatePaths', () => {
    const result = { serverId: ID_A, valid: true } as unknown as ValidateServerPathsResponseDto;

    it('inspects the stored install and mission paths and defaults the profile path to "profiles"', () => {
      const existing = seed({
        id: ID_A,
        name: 'A',
        installPath: path.join(tempRoot, 'stored'),
        profilePath: 'legacyProfiles',
        missionPath: 'mpmissions/stored.map',
      });
      inspect.mockReturnValue(result);

      const out = service.validatePaths(existing, {});

      expect(out).toBe(result);
      expect(inspect).toHaveBeenCalledWith({
        serverId: ID_A,
        platform: process.platform,
        installPath: path.join(tempRoot, 'stored'),
        profilePath: 'profiles',
        missionPath: 'mpmissions/stored.map',
      });
    });

    it('passes the injected platform to the inspector', () => {
      const other: NodeJS.Platform = process.platform === 'win32' ? 'linux' : 'win32';
      const custom = new ServerService({
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        backupRootDir: path.join(tempRoot, 'backups'),
        platform: other,
        inspector: { inspect },
      });
      const existing = seed({ id: ID_A, name: 'A' });
      inspect.mockReturnValue(result);

      custom.validatePaths(existing, {});

      expect(inspect).toHaveBeenCalledWith(expect.objectContaining({ platform: other }));
    });

    it('prefers the overrides over the stored values', () => {
      const existing = seed({ id: ID_A, name: 'A' });
      inspect.mockReturnValue(result);

      service.validatePaths(existing, {
        installPath: path.join(tempRoot, 'draft'),
        profilePath: 'draftProfiles',
        missionPath: 'mpmissions/draft.map',
      });

      expect(inspect).toHaveBeenCalledWith({
        serverId: ID_A,
        platform: process.platform,
        installPath: path.join(tempRoot, 'draft'),
        profilePath: 'draftProfiles',
        missionPath: 'mpmissions/draft.map',
      });
    });

    it('does not change the stored row', () => {
      const existing = seed({ id: ID_A, name: 'A' });
      inspect.mockReturnValue(result);

      service.validatePaths(existing, { installPath: path.join(tempRoot, 'draft') });

      expect(rowOf(ID_A)).toEqual(existing);
    });
  });
  describe('typed query port and serverDZ.cfg', () => {
    const cfgOf = (dir: string) => path.join(dir, 'serverDZ.cfg');
    const backupsRoot = () => path.join(tempRoot, 'backups');
    const backupsOf = (serverId: string) => {
      const dir = path.join(backupsRoot(), serverId);
      return fs.existsSync(dir)
        ? fs.readdirSync(dir).map(name => fs.readFileSync(path.join(dir, name)))
        : [];
    };
    const allBackupDirs = () => (fs.existsSync(backupsRoot()) ? fs.readdirSync(backupsRoot()) : []);
    const createWith = (installPath: string, queryPort: number | undefined, extra = {}) =>
      service.create(createInput({ installPath, queryPort, ...extra }), logger);

    it.each([
      [
        'replaces only the value',
        'hostname = "a"; // c\r\nsteamQueryPort = 27016; // q\r\nmaxPlayers = 12;\r\n',
        'hostname = "a"; // c\r\nsteamQueryPort = 27099; // q\r\nmaxPlayers = 12;\r\n',
      ],
      [
        'keeps a UTF-8 BOM and non-ASCII text',
        '\uFEFFhostname = "Сервер";\nsteamQueryPort=1;\n',
        '\uFEFFhostname = "Сервер";\nsteamQueryPort=27099;\n',
      ],
      [
        'appends a missing setting with CRLF endings',
        'hostname = "a";\r\n',
        'hostname = "a";\r\nsteamQueryPort=27099;\r\n',
      ],
      [
        'appends on a new line when the file has no final newline',
        'a = 1;\nhostname = "a";',
        'a = 1;\nhostname = "a";\nsteamQueryPort=27099;\n',
      ],
      ['fills an empty file', '', 'steamQueryPort=27099;\n'],
    ])('%s, backs up the old file and stores the port', (_name, before, after) => {
      const installDir = makeInstall(before);

      const created = createWith(installDir, 27099);

      expect(fs.readFileSync(cfgOf(installDir))).toEqual(Buffer.from(after, 'utf8'));
      expect(backupsOf(created.server.id)).toEqual([Buffer.from(before, 'utf8')]);
      expect(rowOf(created.server.id)?.queryPort).toBe(27099);
    });

    it('keeps bytes that are not valid UTF-8', () => {
      const installDir = makeInstall();
      const before = Buffer.from('hostname = "\xC0\xE9";\nsteamQueryPort=1;\n', 'latin1');
      fs.writeFileSync(cfgOf(installDir), before);

      createWith(installDir, 27099);

      expect(fs.readFileSync(cfgOf(installDir))).toEqual(
        Buffer.from('hostname = "\xC0\xE9";\nsteamQueryPort=27099;\n', 'latin1'),
      );
    });

    it('does not rewrite or back up a file that already has the port', () => {
      const installDir = makeInstall('steamQueryPort = 27099;\n');

      const created = createWith(installDir, 27099);

      expect(fs.readFileSync(cfgOf(installDir), 'utf8')).toBe('steamQueryPort = 27099;\n');
      expect(backupsOf(created.server.id)).toEqual([]);
    });

    it('leaves serverDZ.cfg alone when no port is typed', () => {
      const installDir = makeInstall('steamQueryPort = 27077;\n');

      const created = createWith(installDir, undefined);

      expect(rowOf(created.server.id)?.queryPort).toBe(27077);
      expect(fs.readFileSync(cfgOf(installDir), 'utf8')).toBe('steamQueryPort = 27077;\n');
    });

    it.each([
      ['has no serverDZ.cfg', () => makeInstall()],
      ['does not exist', () => path.join(tempRoot, 'not-installed')],
    ])('stores the port and creates no file when the folder %s', (_name, makeDir) => {
      const installDir = makeDir();

      const created = createWith(installDir, 27099);

      expect(rowOf(created.server.id)?.queryPort).toBe(27099);
      expect(fs.existsSync(cfgOf(installDir))).toBe(false);
    });

    it('changes nothing when the typed port belongs to another server', () => {
      seed({ id: ID_A, name: 'A', queryPort: 27099 });
      const installDir = makeInstall('steamQueryPort = 27050;\n');

      const err = catchServiceError(() => createWith(installDir, 27099));

      expect(err.fieldErrors?.queryPort).toMatchObject({
        code: 'SERVER_PORT_COLLISION',
        params: { port: 27099, occupiedBy: 'A' },
      });
      expect(fs.readFileSync(cfgOf(installDir), 'utf8')).toBe('steamQueryPort = 27050;\n');
      expect(service.list()).toHaveLength(1);
      expect(allBackupDirs()).not.toContain(ID_A);
    });

    it('names the port, the server and serverDZ.cfg when the file port is taken', () => {
      seed({ id: ID_A, name: 'A', queryPort: 27055 });
      const installDir = makeInstall('steamQueryPort = 27055;\n');

      const err = catchServiceError(() => createWith(installDir, undefined));

      expect(err.fieldErrors?.queryPort).toMatchObject({
        code: 'QUERY_PORT_CFG_COLLISION',
        params: { port: 27055, occupiedBy: 'A' },
      });
      expect(fs.readFileSync(cfgOf(installDir), 'utf8')).toBe('steamQueryPort = 27055;\n');
    });

    it.each([
      [
        'the file cannot be edited safely',
        () => makeInstall('/* unclosed\n'),
        'CONFIG_WRITE_FAILED',
      ],
      [
        'serverDZ.cfg is not a regular file',
        () => {
          const dir = makeInstall();
          fs.mkdirSync(cfgOf(dir));
          return dir;
        },
        'CONFIG_PATH_INVALID',
      ],
    ])('fails and keeps no server record when %s', (_name, makeDir, errorCode) => {
      const installDir = makeDir();

      const err = catchServiceError(() => createWith(installDir, 27099));

      expect(err.errorCode).toBe(errorCode);
      expect(service.list()).toHaveLength(0);
    });

    const APPENDED = 'steamQueryPort=27099;\n';
    const commentOf = (bytes: number) => Buffer.from(`//${'x'.repeat(bytes - 3)}\n`);

    it.each([
      [
        'is UTF-16LE with a BOM',
        Buffer.from('\uFEFFhostname = "a";\r\nsteamQueryPort = 27016;\r\n', 'utf16le'),
        'CONFIG_WRITE_FAILED',
      ],
      [
        'would grow past the size limit',
        commentOf(SERVER_CONFIG_MAX_BYTES - APPENDED.length + 1),
        'CONFIG_FILE_TOO_LARGE',
      ],
    ])('writes nothing and keeps no record when the file %s', (_name, before, errorCode) => {
      const installDir = makeInstall();
      fs.writeFileSync(cfgOf(installDir), before);
      const backupsBefore = allBackupDirs();

      const err = catchServiceError(() => createWith(installDir, 27099));

      expect(err.errorCode).toBe(errorCode);
      expect(service.list()).toHaveLength(0);
      expect(fs.readFileSync(cfgOf(installDir)).equals(before)).toBe(true);
      expect(allBackupDirs()).toEqual(backupsBefore);
    });

    it('writes a file that ends up exactly at the size limit', () => {
      const installDir = makeInstall();
      fs.writeFileSync(cfgOf(installDir), commentOf(SERVER_CONFIG_MAX_BYTES - APPENDED.length));

      createWith(installDir, 27099);

      expect(fs.statSync(cfgOf(installDir)).size).toBe(SERVER_CONFIG_MAX_BYTES);
    });

    it('fails and keeps no server record when the backup cannot be written', () => {
      const blocked = path.join(tempRoot, 'backup-root-is-a-file');
      fs.writeFileSync(blocked, '');
      const installDir = makeInstall('steamQueryPort = 1;\n');
      const broken = new ServerService({
        db: dbInstance.db,
        sqlite: dbInstance.sqlite,
        backupRootDir: blocked,
        platform: process.platform,
        inspector: { inspect },
      });

      const err = catchServiceError(() =>
        broken.create(createInput({ installPath: installDir, queryPort: 27099 }), logger),
      );

      expect(err.errorCode).toBe('CONFIG_BACKUP_FAILED');
      expect(err.statusCode).toBe(500);
      expect(broken.list()).toHaveLength(0);
      expect(fs.readFileSync(cfgOf(installDir), 'utf8')).toBe('steamQueryPort = 1;\n');
    });

    it('does not hide an unexpected error while resolving the folder to write', () => {
      vi.mocked(validateLexicalCandidate).mockImplementationOnce(() => {
        throw new TypeError('boom');
      });

      expect(() =>
        writeServerDzQueryPort({
          installPath: tempRoot,
          port: 27099,
          serverId: ID_A,
          backupRootDir: backupsRoot(),
          platform: process.platform,
          beforeWrite: () => undefined,
        }),
      ).toThrow('boom');
    });

    describe('while another server uses the same folder', () => {
      const CFG = 'steamQueryPort = 27050;\n';

      it.each(['running', 'starting'] as const)(
        'refuses to change serverDZ.cfg of a %s server and writes nothing',
        status => {
          const installDir = makeInstall(CFG);
          seed({ id: ID_A, name: 'A', status, installPath: installDir });

          const err = catchServiceError(() => createWith(installDir, 27099));

          expect(err.statusCode).toBe(409);
          expect(err.fieldErrors?.queryPort).toMatchObject({
            code: 'QUERY_PORT_CFG_IN_USE',
            params: { name: 'A', status },
          });
          expect(fs.readFileSync(cfgOf(installDir), 'utf8')).toBe(CFG);
          expect(service.list()).toHaveLength(1);
        },
      );

      it.runIf(process.platform === 'win32')('matches the folder regardless of case', () => {
        const installDir = makeInstall(CFG);
        seed({ id: ID_A, name: 'A', status: 'running', installPath: installDir.toUpperCase() });

        const err = catchServiceError(() => createWith(installDir, 27099));

        expect(err.errorCode).toBe('SERVER_RUNNING_CONFIG_LOCKED');
      });

      it.each([
        ['no port is typed', undefined],
        ['the typed port is already in the file', 27050],
      ])('creates when %s', (_name, queryPort) => {
        const installDir = makeInstall(CFG);
        seed({ id: ID_A, name: 'A', status: 'running', queryPort: 27001, installPath: installDir });

        createWith(installDir, queryPort);

        expect(service.list()).toHaveLength(2);
      });

      it('writes when that server is stopped', () => {
        const installDir = makeInstall(CFG);
        seed({ id: ID_A, name: 'A', installPath: installDir });

        createWith(installDir, 27099);

        expect(fs.readFileSync(cfgOf(installDir), 'utf8')).toBe('steamQueryPort = 27099;\n');
      });

      it('ignores running servers in other or missing folders', () => {
        const installDir = makeInstall(CFG);
        seed({ id: ID_A, name: 'A', status: 'running', installPath: makeInstall() });
        seed({
          id: ID_B,
          name: 'B',
          status: 'running',
          gamePort: 2502,
          queryPort: 27030,
          rconPort: 2510,
          installPath: path.join(tempRoot, 'gone'),
        });

        createWith(installDir, 27099);

        expect(service.list()).toHaveLength(3);
      });

      it('does not hide an unexpected error while comparing folders', () => {
        const installDir = makeInstall(CFG);
        const other = path.join(tempRoot, 'unexpected');
        seed({ id: ID_A, name: 'A', status: 'running', installPath: other });
        const resolve = vi
          .mocked(resolveInstallRoot)
          .getMockImplementation() as typeof resolveInstallRoot;
        vi.mocked(resolveInstallRoot).mockImplementation((dir, platform) => {
          if (dir === other) throw new Error('boom');
          return resolve(dir, platform);
        });

        expect(() => createWith(installDir, 27099)).toThrow('boom');
        expect(service.list()).toHaveLength(1);
        vi.mocked(resolveInstallRoot).mockImplementation(resolve);
      });
    });
  });

  describe('readDiskQueryPort', () => {
    it('reads steamQueryPort from the folder', () => {
      expect(service.readDiskQueryPort(makeInstall('steamQueryPort = 27021;\n'))).toBe(27021);
    });

    it('refuses a relative path', () => {
      const err = catchServiceError(() => service.readDiskQueryPort('relative/install'));
      expect(err.statusCode).toBe(400);
    });
  });
});
