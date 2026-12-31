import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import {
  type ServerLogFileDto,
  type ServerLogKind,
  serverLogKindSchema,
} from '@aegis/api-contracts';
import type { Server } from '@aegis/database';

import {
  findNewestLogFile,
  isPlainLogFileName,
  LOG_KIND_CONFIG,
  type LogFileInfo,
  resolveLogFileInDir,
} from '../services/logs/server-log';
import { resolveProfileDirectory } from '../services/server/battleye-config.service';
import { ConfigStorageError } from '../services/server/config-atomic-writer';
import { sendApiError } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { resolveServerByIdOrSendError } from './servers';

export type LogParams = { Params: { id: string; kind: string } };

export interface ResolvedLogTarget {
  server: Server;
  kind: ServerLogKind;
  dir: string | null;
}

export function toLogFileDto(file: LogFileInfo): ServerLogFileDto {
  return {
    name: file.name,
    size: file.size,
    modifiedAt: file.modifiedAt.toISOString(),
  };
}

export function sanitizeAttachmentFileName(name: string): string {
  return name.replace(/["\r\n]/g, '_');
}

/** The profiles directory (`null` while missing) wrapped in an object, or `null` after sending the error. */
export function resolveProfileDirectoryOrSend(
  reply: FastifyReply,
  server: Server,
): { dir: string | null } | null {
  try {
    return { dir: resolveProfileDirectory(server) };
  } catch (error) {
    if (!(error instanceof ConfigStorageError)) throw error;
    sendApiError(reply, error.statusCode, error.errorCode, {
      message: error.message,
      params: error.params,
    });
    return null;
  }
}

/**
 * Resolves the server, the log kind, and the profiles directory, or sends the error.
 * The directory is `null` while it does not exist yet (no logs written).
 */
export function resolveLogTarget(
  fastify: FastifyInstance,
  params: { id: string; kind: string },
  reply: FastifyReply,
): ResolvedLogTarget | null {
  const server = resolveServerByIdOrSendError(fastify, { id: params.id }, reply);
  if (!server) {
    return null;
  }
  const kind = parseOrSend(reply, serverLogKindSchema, params.kind, {
    message: `Unknown log kind '${params.kind}'.`,
  });
  if (!kind) {
    return null;
  }
  const profile = resolveProfileDirectoryOrSend(reply, server);
  return profile && { server, kind, dir: profile.dir };
}

/**
 * Resolves a caller-supplied `?file=` strictly inside the server's profiles directory for `kind`,
 * sending a 400 (invalid filename/kind mismatch) or 404 (missing file) on failure.
 */
export async function resolveRequestedLogFile(
  reply: FastifyReply,
  target: ResolvedLogTarget,
  fileName: string,
): Promise<LogFileInfo | null> {
  const { pattern, label } = LOG_KIND_CONFIG[target.kind];
  if (!isPlainLogFileName(fileName, pattern)) {
    sendApiError(
      reply,
      400,
      'SERVER_LOG_FILE_INVALID',
      `The log file must be a ${label} file name in the profiles directory.`,
    );
    return null;
  }
  const result = target.dir
    ? await resolveLogFileInDir(target.dir, fileName, target.kind)
    : ({ ok: false, reason: 'not_found' } as const);
  if (!result.ok) {
    // 'invalid' cannot occur here: the name was checked by isPlainLogFileName above.
    sendApiError(reply, 404, 'SERVER_LOG_NOT_FOUND', {
      message: `Log file '${fileName}' was not found.`,
      params: { name: target.server.name, file: fileName },
    });
    return null;
  }
  return result.file;
}

/**
 * The requested file, or the newest one of the kind. Returns `null` after sending an error;
 * `{ file: null }` means the kind has no log file yet.
 */
export async function resolveLogFileOrNewest(
  reply: FastifyReply,
  target: ResolvedLogTarget,
  requested: string | undefined,
): Promise<{ file: LogFileInfo | null } | null> {
  if (requested !== undefined) {
    const file = await resolveRequestedLogFile(reply, target, requested);
    return file && { file };
  }
  const { pattern } = LOG_KIND_CONFIG[target.kind];
  return { file: target.dir ? await findNewestLogFile(target.dir, pattern) : null };
}

/** Runs `run` with a signal that aborts when the client closes the connection. */
export async function withRequestAbort<T>(
  request: FastifyRequest,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const abort = new AbortController();
  const onClose = () => abort.abort();
  request.raw.once('close', onClose);
  try {
    return await run(abort.signal);
  } finally {
    request.raw.off('close', onClose);
  }
}
