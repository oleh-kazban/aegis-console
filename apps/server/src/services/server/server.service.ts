import { asc, eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import type { z } from 'zod';

import {
  type createServerSchema,
  DEFAULT_LAUNCH_OPTIONS,
  DEFAULT_RESTART_SCHEDULE_TIMES,
  isServerActiveStatus,
  SERVER_STATUS,
  type ServerWarningDto,
  type UpdateServerDto,
  type ValidateServerPathsRequestDto,
  type ValidateServerPathsResponseDto,
} from '@aegis/api-contracts';
import {
  type DatabaseInstance,
  type DsmDatabase,
  type Server,
  serverRestartSchedules,
  servers,
} from '@aegis/database';
import { DEFAULT_MAX_PLAYERS } from '@aegis/dayz-config';

import { ServiceError } from '../service-error';

import { battlEyeConfigService, type BattlEyeSyncLogger } from './battleye-config.service';
import { ConfigStorageError } from './config-atomic-writer';
import { detectInstallPathWarnings } from './install-path-warnings';
import { areLaunchOptionsEqual, readLaunchOptions } from './launch-command.service';
import {
  DEFAULT_MISSION_PATH,
  DEFAULT_PROFILE_PATH,
  readDiskCreationDefaults,
} from './server-creation-defaults';
import { resolveInstallRoot, writeServerDzQueryPort } from './server-dz-config.service';
import {
  type ServerFsInspectorService,
  serverFsInspectorService,
} from './server-fs-inspector.service';
import { isHostAbsolutePath } from './server-path-safety';
import {
  findServerFieldConflicts,
  pickAvailableQueryPort,
  resolveCreationPorts,
} from './server-port-rules';
import { decryptServerSecrets, resolveEncryptedServerSecrets } from './server-secrets';

const LOCKED_CONFIG_KEYS = [
  'name',
  'installPath',
  'missionPath',
  'gamePort',
  'rconPort',
  'rconIp',
] as const;

export interface ServerServiceDeps {
  db: DsmDatabase;
  sqlite: DatabaseInstance['sqlite'];
  backupRootDir: string;
  platform?: NodeJS.Platform;
  inspector?: Pick<ServerFsInspectorService, 'inspect'>;
}

function relativeInstallPathError(): ServiceError {
  const message = 'Install path must be an absolute path';
  return new ServiceError(400, 'VALIDATION_FAILED', message, {
    fieldErrors: { installPath: { code: 'VALIDATION_FAILED', message } },
  });
}

function checkRunningMutationViolation(existing: Server, data: UpdateServerDto): boolean {
  if (!isServerActiveStatus(existing.status)) {
    return false;
  }

  if (data.rconPassword !== undefined) {
    return true;
  }

  if (
    data.launchOptions !== undefined &&
    !areLaunchOptionsEqual(data.launchOptions, readLaunchOptions(existing))
  ) {
    return true;
  }

  return LOCKED_CONFIG_KEYS.some(key => data[key] !== undefined && data[key] !== existing[key]);
}

function hasRconSettingsChanged(existing: Server, data: UpdateServerDto): boolean {
  return (
    data.rconPassword !== undefined ||
    (data.rconPort !== undefined && data.rconPort !== existing.rconPort) ||
    (data.rconIp !== undefined && data.rconIp !== existing.rconIp)
  );
}

export class ServerService {
  constructor(private readonly deps: ServerServiceDeps) {}

  private get platform(): NodeJS.Platform {
    return this.deps.platform ?? process.platform;
  }

  list(): Server[] {
    return this.deps.db.select().from(servers).all();
  }

  get(id: string): Server | undefined {
    return this.deps.db.select().from(servers).where(eq(servers.id, id)).get();
  }

  readDiskQueryPort(installPath: string): number | null {
    if (!isHostAbsolutePath(installPath.trim(), this.platform)) {
      throw relativeInstallPathError();
    }
    return readDiskCreationDefaults(installPath, this.platform).explicitQueryPort;
  }

  create(
    data: z.output<typeof createServerSchema>,
    logger: BattlEyeSyncLogger,
  ): { server: Server; warnings: ServerWarningDto[] } {
    const { db, sqlite } = this.deps;
    if (!isHostAbsolutePath(data.installPath.trim(), this.platform)) {
      throw relativeInstallPathError();
    }
    const disk = readDiskCreationDefaults(data.installPath, this.platform);

    const secretOutcome = resolveEncryptedServerSecrets(
      { rconPassword: data.rconPassword },
      { rconPasswordEncrypted: null, rconPasswordLegacy: null },
    );
    if (!secretOutcome.ok) {
      throw new ServiceError(500, secretOutcome.errorCode, secretOutcome.message);
    }

    const serverId = crypto.randomUUID();
    const now = new Date();
    const profilePath = data.profilePath ?? DEFAULT_PROFILE_PATH;
    const diskMissionPath = disk.missionTemplate ? `mpmissions/${disk.missionTemplate}` : null;
    const missionPath =
      data.missionPath ?? diskMissionPath ?? disk.discoveredMissionPath ?? DEFAULT_MISSION_PATH;
    const maxPlayers = data.maxPlayers ?? disk.maxPlayers ?? DEFAULT_MAX_PLAYERS;

    const createTransaction = sqlite.transaction(() => {
      const allServers = db.select().from(servers).all();
      const candidateQueryPort =
        data.queryPort ??
        disk.explicitQueryPort ??
        pickAvailableQueryPort(allServers, [data.gamePort, data.rconPort]);
      const diskQuerySelfCollides =
        data.queryPort === undefined &&
        disk.explicitQueryPort !== null &&
        (disk.explicitQueryPort === data.gamePort || disk.explicitQueryPort === data.rconPort);

      const resolution = resolveCreationPorts(
        allServers,
        {
          name: data.name,
          gamePort: data.gamePort,
          queryPort: candidateQueryPort,
          rconPort: data.rconPort,
        },
        diskQuerySelfCollides,
      );
      if (resolution.conflict) {
        const { queryPort } = resolution.conflict.fieldErrors;
        if (queryPort && data.queryPort === undefined && disk.explicitQueryPort !== null) {
          queryPort.code = diskQuerySelfCollides
            ? 'QUERY_PORT_CFG_NOT_DISTINCT'
            : 'QUERY_PORT_CFG_COLLISION';
        }
        return { ok: false as const, conflict: resolution.conflict };
      }

      if (data.isDefault) {
        db.update(servers).set({ isDefault: false }).run();
      }

      db.insert(servers)
        .values({
          id: serverId,
          name: data.name,
          description: data.description ?? null,
          status: SERVER_STATUS.STOPPED,
          installPath: data.installPath,
          profilePath,
          missionPath,
          gamePort: data.gamePort,
          queryPort: resolution.queryPort,
          rconPort: data.rconPort,
          rconIp: data.rconIp,
          maxPlayers,
          rconPassword: secretOutcome.rconPassword,
          rconPasswordEncrypted: secretOutcome.rconPasswordEncrypted,
          launchOptions: data.launchOptions ?? DEFAULT_LAUNCH_OPTIONS,
          isDefault: data.isDefault ?? false,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      db.insert(serverRestartSchedules)
        .values(
          DEFAULT_RESTART_SCHEDULE_TIMES.map(timeOfDay => ({
            id: crypto.randomUUID(),
            serverId,
            timeOfDay,
            enabled: false,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();

      // Last inside the transaction: a failed write rolls the new server back.
      if (data.queryPort !== undefined) {
        writeServerDzQueryPort({
          installPath: data.installPath,
          port: data.queryPort,
          serverId,
          backupRootDir: this.deps.backupRootDir,
          platform: this.platform,
          beforeWrite: installReal => this.assertInstallNotInUse(allServers, installReal),
        });
      }

      return { ok: true as const };
    });

    let outcome: ReturnType<typeof createTransaction>;
    try {
      outcome = createTransaction.immediate();
    } catch (err) {
      if (!(err instanceof ConfigStorageError)) {
        throw err;
      }
      throw new ServiceError(err.statusCode, err.errorCode, err.message, { params: err.params });
    }
    if (!outcome.ok) {
      throw this.conflictError(outcome.conflict);
    }

    const server = this.readBack(serverId);
    if (data.rconPassword) {
      this.tryBestEffortBattlEyeSync(server, logger);
    }
    return { server, warnings: detectInstallPathWarnings(data.installPath, this.platform) };
  }

  update(existing: Server, data: UpdateServerDto, logger: BattlEyeSyncLogger): Server {
    const { db, sqlite } = this.deps;
    const { id } = existing;

    if (data.installPath && !isHostAbsolutePath(data.installPath.trim(), this.platform)) {
      throw relativeInstallPathError();
    }

    // GUARD-SRV-03: Running Configuration Mutation Guard
    if (checkRunningMutationViolation(existing, data)) {
      throw new ServiceError(
        409,
        'SERVER_RUNNING_CONFIG_LOCKED',
        `Cannot alter server configuration while "${existing.name}" is ${existing.status}.`,
        { params: { id: existing.id, name: existing.name, status: existing.status } },
      );
    }

    const candidateGamePort = data.gamePort ?? existing.gamePort;
    const candidateQueryPort = existing.queryPort;
    const candidateRconPort = data.rconPort ?? existing.rconPort;

    if (new Set([candidateGamePort, candidateQueryPort, candidateRconPort]).size !== 3) {
      const message = 'Effective gamePort, queryPort, and rconPort must all be distinct';
      throw new ServiceError(400, 'SERVER_PORTS_NOT_DISTINCT', message, {
        fieldErrors: {
          gamePort: {
            code: 'PORTS_NOT_DISTINCT',
            message,
          },
        },
      });
    }

    const secretOutcome = resolveEncryptedServerSecrets(
      {
        rconPassword: data.rconPassword,
      },
      {
        rconPasswordEncrypted: existing.rconPasswordEncrypted,
        rconPasswordLegacy: existing.rconPassword,
      },
    );
    if (!secretOutcome.ok) {
      throw new ServiceError(500, secretOutcome.errorCode, secretOutcome.message);
    }

    const updateTransaction = sqlite.transaction(() => {
      const allServers = db.select().from(servers).all();
      const conflict = findServerFieldConflicts(
        allServers,
        {
          name: data.name && data.name !== existing.name ? data.name : undefined,
          gamePort: candidateGamePort,
          queryPort: candidateQueryPort,
          rconPort: candidateRconPort,
        },
        id,
      );
      if (conflict) {
        return { ok: false as const, conflict };
      }

      if (data.isDefault) {
        db.update(servers).set({ isDefault: false }).run();
      }

      db.update(servers)
        .set({
          name: data.name ?? existing.name,
          description: data.description !== undefined ? data.description : existing.description,
          installPath: data.installPath ?? existing.installPath,
          missionPath: data.missionPath ?? existing.missionPath,
          gamePort: candidateGamePort,
          rconPort: candidateRconPort,
          rconIp: data.rconIp ?? existing.rconIp,
          publicAddress:
            data.publicAddress !== undefined ? data.publicAddress : existing.publicAddress,
          playerMessageLanguage: data.playerMessageLanguage ?? existing.playerMessageLanguage,
          playerWarningMinutes: data.playerWarningMinutes ?? existing.playerWarningMinutes,
          rconPassword: secretOutcome.rconPassword,
          rconPasswordEncrypted: secretOutcome.rconPasswordEncrypted,
          launchOptions: data.launchOptions ?? readLaunchOptions(existing),
          isDefault: data.isDefault !== undefined ? data.isDefault : existing.isDefault,
          autoRestart: data.autoRestart,
          startWithAegis: data.startWithAegis,
          // Off and on again must not bring back a restart that was waiting.
          ...(data.autoRestart === false ? { autoRestartDueAt: null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(servers.id, id))
        .run();

      return { ok: true as const };
    });

    const outcome = updateTransaction.immediate();
    if (!outcome.ok) {
      throw this.conflictError(outcome.conflict);
    }

    const server = this.readBack(id);
    if (hasRconSettingsChanged(existing, data)) {
      this.tryBestEffortBattlEyeSync(server, logger);
    }
    return server;
  }

  remove(existing: Server): void {
    const { db, sqlite } = this.deps;
    const { id } = existing;

    // GUARD-SRV-01: Active Process Termination Guard
    if (isServerActiveStatus(existing.status)) {
      throw new ServiceError(
        409,
        'SERVER_RUNNING_DELETE_LOCKED',
        'Cannot delete server while it is running. Stop the server first.',
        { params: { id: existing.id, name: existing.name, status: existing.status } },
      );
    }

    const executeDelete = sqlite.transaction(() => {
      db.delete(servers).where(eq(servers.id, id)).run();

      if (existing.isDefault) {
        const remaining = db.select().from(servers).orderBy(asc(servers.createdAt)).limit(1).all();

        if (remaining.length > 0) {
          db.update(servers).set({ isDefault: true }).where(eq(servers.id, remaining[0].id)).run();
        }
      }
    });

    executeDelete();
  }

  validatePaths(
    existing: Server,
    overrides: ValidateServerPathsRequestDto,
  ): ValidateServerPathsResponseDto {
    const inspector = this.deps.inspector ?? serverFsInspectorService;
    return inspector.inspect({
      serverId: existing.id,
      platform: this.platform,
      installPath: overrides.installPath ?? existing.installPath,
      profilePath: overrides.profilePath ?? DEFAULT_PROFILE_PATH,
      missionPath: overrides.missionPath ?? existing.missionPath,
    });
  }

  /** A running server must not have its serverDZ.cfg rewritten through a second record. */
  private assertInstallNotInUse(allServers: Server[], installReal: string): void {
    const key = (dir: string) => (this.platform === 'win32' ? dir.toLowerCase() : dir);
    const active = allServers.find(other => {
      if (!isServerActiveStatus(other.status)) return false;
      try {
        return key(resolveInstallRoot(other.installPath, this.platform)) === key(installReal);
      } catch (err) {
        if (err instanceof ConfigStorageError) return false;
        throw err;
      }
    });
    if (!active) return;

    const message = `serverDZ.cfg is in use by "${active.name}" (${active.status})`;
    const params = { id: active.id, name: active.name, status: active.status };
    throw new ServiceError(409, 'SERVER_RUNNING_CONFIG_LOCKED', message, {
      params,
      fieldErrors: { queryPort: { code: 'QUERY_PORT_CFG_IN_USE', message, params } },
    });
  }

  private conflictError(conflict: {
    errorCode: ServiceError['errorCode'];
    message: string;
    params: NonNullable<ServiceError['params']>;
    fieldErrors: NonNullable<ServiceError['fieldErrors']>;
  }): ServiceError {
    return new ServiceError(409, conflict.errorCode, conflict.message, {
      params: conflict.params,
      fieldErrors: conflict.fieldErrors,
    });
  }

  private readBack(serverId: string): Server {
    const saved = this.get(serverId);
    if (!saved) {
      throw new ServiceError(
        500,
        'INTERNAL_SERVER_ERROR',
        'Server record could not be read back after saving.',
      );
    }
    return saved;
  }

  private tryBestEffortBattlEyeSync(saved: Server, logger: BattlEyeSyncLogger): void {
    if (isServerActiveStatus(saved.status)) {
      return;
    }

    const decrypted = decryptServerSecrets(saved);
    if (!decrypted.ok) {
      logger.warn(
        { serverId: saved.id, errorCode: decrypted.errorCode, message: decrypted.message },
        'Skipped BattlEye config auto-sync because credentials could not be decrypted',
      );
      return;
    }

    battlEyeConfigService.tryAutoSyncOnSave(saved, decrypted.secrets.rconPassword, {
      logger,
      backupRootDir: this.deps.backupRootDir,
    });
  }
}
