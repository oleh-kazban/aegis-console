import type { FastifyInstance } from 'fastify';

import {
  LOG_LINES_EVENT,
  LOG_ROTATED_EVENT,
  serverLogStreamQuerySchema,
} from '@aegis/api-contracts';

import { findNewestLogFile, LOG_KIND_CONFIG, LogFollower } from '../services/logs/server-log';
import { openEventStream } from '../services/realtime/event-stream';
import { resolveProfileDirectory } from '../services/server/battleye-config.service';
import { sendApiError } from '../utils/api-error';
import { parseOrSend } from '../utils/request-parse';

import { type LogParams, resolveLogTarget, resolveRequestedLogFile } from './server-logs.helpers';

/** Each stream runs a 250 ms polling follower, so the number of open streams is capped. */
export const MAX_LOG_STREAMS_PER_SESSION = 5;
export const MAX_LOG_STREAMS_TOTAL = 20;

/** Registers the live log stream route (DSM-00206, DSM-00209). Caps are per Fastify instance. */
export function registerServerLogStreamRoute(fastify: FastifyInstance): void {
  const streamsBySession = new Map<string, number>();
  let totalStreams = 0;

  // GET /api/v1/servers/:id/logs/:kind/stream?ticket=&file=&from= - Live lines
  fastify.get<LogParams>(
    '/:id/logs/:kind/stream',
    { onRequest: [fastify.authenticateSse] },
    async (request, reply) => {
      const query = parseOrSend(reply, serverLogStreamQuerySchema, request.query);
      if (!query) return;
      const target = resolveLogTarget(fastify, request.params, reply);
      if (!target) {
        return;
      }
      const { server, kind, dir } = target;
      const { pattern } = LOG_KIND_CONFIG[kind];

      const sessionId = request.user.sid;

      let file: { name: string; path: string } | null = null;
      let followRotation = true;
      if (query.file !== undefined) {
        const found = await resolveRequestedLogFile(reply, target, query.file);
        if (!found) {
          return;
        }
        file = found;
        const newest = dir ? await findNewestLogFile(dir, pattern) : null;
        followRotation = newest === null || newest.name === found.name;
      }

      // Counted after the awaits above, so concurrent opens cannot all pass the check.
      if (
        totalStreams >= MAX_LOG_STREAMS_TOTAL ||
        (streamsBySession.get(sessionId) ?? 0) >= MAX_LOG_STREAMS_PER_SESSION
      ) {
        return sendApiError(
          reply,
          429,
          'SERVER_LOG_STREAM_LIMIT',
          'Too many live log streams are open.',
        );
      }
      totalStreams += 1;
      streamsBySession.set(sessionId, (streamsBySession.get(sessionId) ?? 0) + 1);
      let released = false;
      const releaseSlot = () => {
        if (released) return;
        released = true;
        totalStreams -= 1;
        const left = (streamsBySession.get(sessionId) ?? 1) - 1;
        if (left <= 0) streamsBySession.delete(sessionId);
        else streamsBySession.set(sessionId, left);
      };

      try {
        const stream = openEventStream(reply);
        const follower = new LogFollower({
          file,
          from: query.from,
          // No file yet: wait for the server to write one (profiles dir may not exist yet either).
          resolve: async () => {
            try {
              const current = resolveProfileDirectory(server);
              return current ? await findNewestLogFile(current, pattern) : null;
            } catch {
              // A profile directory that cannot be resolved or listed means "no file yet"; the follower retries.
              return null;
            }
          },
          onLines: event => stream.send(LOG_LINES_EVENT, event),
          onRotated: followRotation ? event => stream.send(LOG_ROTATED_EVENT, event) : undefined,
        });
        follower.start();
        // The stream keeps its own heartbeat; the hub only ends it when the session ends.
        const untrack = fastify.sseHub.track(
          { userId: request.user.sub, sid: request.user.sid },
          stream.end,
        );
        // Runs at once when the client already disconnected, so nothing keeps polling.
        stream.onClose(() => {
          untrack();
          follower.stop();
          releaseSlot();
        });
      } catch (error) {
        releaseSlot();
        // The reply is hijacked, so Fastify cannot answer: end the half-open stream here.
        if (!reply.raw.writableEnded) reply.raw.end();
        throw error;
      }
    },
  );
}
