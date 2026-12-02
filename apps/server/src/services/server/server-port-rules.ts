import {
  type ApiErrorCode,
  type ApiErrorParams,
  type ApiFieldErrorsMap,
  DEFAULT_QUERY_PORT,
  PORT_MAX,
} from '@aegis/api-contracts';
import type { Server } from '@aegis/database';

const PORT_FIELD_KEYS = ['gamePort', 'queryPort', 'rconPort'] as const;

export const MIN_QUERY_PORT = DEFAULT_QUERY_PORT;
export const MAX_QUERY_PORT = PORT_MAX;

export interface ServerConflictCandidate {
  name?: string;
  gamePort: number;
  queryPort: number;
  rconPort: number;
}

export interface AggregatedServerConflict {
  errorCode: ApiErrorCode;
  message: string;
  params: ApiErrorParams;
  fieldErrors: ApiFieldErrorsMap;
}

export function findPortCollisionIssue(
  targetServers: Server[],
  port: number,
): { message: string; params: ApiErrorParams } | null {
  for (const s of targetServers) {
    if (s.gamePort === port || s.queryPort === port || s.rconPort === port) {
      return {
        message: `Port ${port} collides with existing server '${s.name}' (ID: ${s.id})`,
        params: {
          port,
          occupiedBy: s.name,
          occupiedById: s.id,
        },
      };
    }
  }
  return null;
}

export function findServerFieldConflicts(
  allServers: Server[],
  candidate: ServerConflictCandidate,
  excludeServerId?: string,
): AggregatedServerConflict | null {
  const targetServers = excludeServerId
    ? allServers.filter(s => s.id !== excludeServerId)
    : allServers;

  const fieldErrors: ApiFieldErrorsMap = {};
  let primaryConflict: {
    errorCode: ApiErrorCode;
    message: string;
    params: ApiErrorParams;
  } | null = null;

  if (candidate.name !== undefined && targetServers.some(s => s.name === candidate.name)) {
    const message = `Server with name '${candidate.name}' already exists`;
    const params: ApiErrorParams = { name: candidate.name };
    fieldErrors.name = {
      code: 'SERVER_NAME_CONFLICT',
      message,
      params,
    };
    primaryConflict = {
      errorCode: 'SERVER_NAME_CONFLICT',
      message,
      params,
    };
  }

  for (const portKey of PORT_FIELD_KEYS) {
    const collision = findPortCollisionIssue(targetServers, candidate[portKey]);
    if (collision) {
      fieldErrors[portKey] = {
        code: 'SERVER_PORT_COLLISION',
        message: collision.message,
        params: collision.params,
      };
      if (!primaryConflict) {
        primaryConflict = {
          errorCode: 'SERVER_PORT_COLLISION',
          message: collision.message,
          params: collision.params,
        };
      }
    }
  }

  if (!primaryConflict) {
    return null;
  }

  return {
    ...primaryConflict,
    fieldErrors,
  };
}

export function pickAvailableQueryPort(
  allServers: Server[],
  requestedPorts: number[],
): number | null {
  const occupied = new Set<number>(requestedPorts);
  for (const server of allServers) {
    occupied.add(server.gamePort);
    occupied.add(server.queryPort);
    occupied.add(server.rconPort);
  }
  for (let port = MIN_QUERY_PORT; port <= MAX_QUERY_PORT; port += 1) {
    if (!occupied.has(port)) {
      return port;
    }
  }
  return null;
}

type CreationCandidate = Omit<ServerConflictCandidate, 'queryPort'> & { queryPort: number | null };

export function resolveCreationPortConflict(
  allServers: Server[],
  candidate: CreationCandidate & { queryPort: number },
  diskQuerySelfCollides: boolean,
): AggregatedServerConflict | null;
export function resolveCreationPortConflict(
  allServers: Server[],
  candidate: CreationCandidate & { queryPort: null },
  diskQuerySelfCollides: boolean,
): AggregatedServerConflict;
export function resolveCreationPortConflict(
  allServers: Server[],
  candidate: CreationCandidate,
  diskQuerySelfCollides: boolean,
): AggregatedServerConflict | null;
export function resolveCreationPortConflict(
  allServers: Server[],
  candidate: CreationCandidate,
  diskQuerySelfCollides: boolean,
): AggregatedServerConflict | null {
  const dbConflict = findServerFieldConflicts(allServers, {
    name: candidate.name,
    gamePort: candidate.gamePort,
    queryPort: candidate.queryPort ?? -1,
    rconPort: candidate.rconPort,
  });

  if (candidate.queryPort !== null && !diskQuerySelfCollides) {
    return dbConflict;
  }

  const queryPortMessage =
    candidate.queryPort === null
      ? `No available Steam query port in range ${MIN_QUERY_PORT}-${MAX_QUERY_PORT}`
      : `Port ${candidate.queryPort} from serverDZ.cfg collides with requested gamePort or rconPort`;
  const queryPortParams: ApiErrorParams =
    candidate.queryPort === null ? {} : { port: candidate.queryPort };
  const fieldErrors: ApiFieldErrorsMap = {
    ...(dbConflict?.fieldErrors ?? {}),
    queryPort: {
      code: 'SERVER_PORT_COLLISION',
      message: queryPortMessage,
      params: queryPortParams,
    },
  };

  if (dbConflict) {
    return { ...dbConflict, fieldErrors };
  }

  return {
    errorCode: 'SERVER_PORT_COLLISION',
    message: queryPortMessage,
    params: queryPortParams,
    fieldErrors,
  };
}

export type CreationPortResolution =
  { conflict: AggregatedServerConflict } | { conflict: null; queryPort: number };

/** A null query port always yields a conflict, so a clean result carries a real port. */
export function resolveCreationPorts(
  allServers: Server[],
  candidate: CreationCandidate,
  diskQuerySelfCollides: boolean,
): CreationPortResolution {
  const { queryPort } = candidate;
  const nullPort = { ...candidate, queryPort: null };
  const withPort = { ...candidate, queryPort };
  return queryPort === null
    ? { conflict: resolveCreationPortConflict(allServers, nullPort, diskQuerySelfCollides) }
    : toResolution(
        resolveCreationPortConflict(allServers, withPort, diskQuerySelfCollides),
        queryPort,
      );
}

function toResolution(
  conflict: AggregatedServerConflict | null,
  queryPort: number,
): CreationPortResolution {
  return conflict ? { conflict } : { conflict: null, queryPort };
}
