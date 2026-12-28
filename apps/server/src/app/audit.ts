import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { AuditAction } from '@aegis/api-contracts';

const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MODULE_ROUTE = /^\/api\/v1\/(?:servers\/:id\/)?modules\/([^/]+)\/.+/;

const MODULE_ACTIONS: Record<string, AuditAction> = {
  POST: 'moduleItemAdd',
  DELETE: 'moduleItemRemove',
};

/** Names the item a module route acted on, when it is only known from the result. */
export function setAuditTarget(request: FastifyRequest, name: string): void {
  request.auditNote = { ...request.auditNote, target: name };
}

/** The target and item count of a bulk action. */
export function auditItems(names: readonly string[]) {
  return { target: names.join(', '), details: { count: names.length } };
}

/** Module routes are recorded without declaring anything; the Target names the module and item. */
function moduleRecord(request: FastifyRequest): { action: AuditAction; target: string } | null {
  const moduleId = MODULE_ROUTE.exec(request.routeOptions.url ?? '')?.[1];
  if (!moduleId) return null;
  const params = Object.entries((request.params ?? {}) as Record<string, string>);
  const name = request.auditNote?.target ?? params.filter(([key]) => key !== 'id').at(-1)?.[1];
  const action = MODULE_ACTIONS[request.method] ?? 'moduleItemChange';
  return { action, target: name ? `${moduleId} / ${name}` : moduleId };
}

/**
 * One record per accepted (2xx) mutating request. A route declares `config.audit`; its handler adds
 * names to `request.auditNote`. Request bodies are never read here.
 */
export function registerAudit(app: FastifyInstance): void {
  // Read before the handler, which may rename or delete the server.
  app.addHook('preHandler', async request => {
    if (
      !MUTATING_METHODS.has(request.method) ||
      !request.routeOptions.url?.startsWith('/api/v1/servers/:id')
    ) {
      return;
    }
    const server = app.serverService.get((request.params as { id: string }).id);
    if (server) request.auditServer = { id: server.id, name: server.name };
  });

  app.addHook('onSend', async (request, reply, payload) => {
    const note = request.auditNote;
    const accepted = reply.statusCode >= 200 && reply.statusCode <= 299;
    if (!MUTATING_METHODS.has(request.method) || !(accepted || note?.partial)) return payload;
    const declared = note?.action ?? request.routeOptions.config?.audit;
    const fromModule = declared === undefined ? moduleRecord(request) : null;
    const action = declared || fromModule?.action;
    if (action) {
      const server = note?.server ?? request.auditServer;
      app.auditLog.record({
        action,
        actorType: 'user',
        actor: note?.actor ?? request.user?.username,
        serverId: server?.id,
        serverName: server?.name,
        target: fromModule?.target ?? note?.target,
        clientAddress: note?.clientAddress,
        details: note?.details,
      });
    }
    return payload;
  });

  const purge = () => {
    try {
      app.auditLog.purge();
    } catch (error) {
      app.log.error(error, 'Failed to purge old audit records');
    }
  };
  let timer: NodeJS.Timeout | undefined;
  app.addHook('onReady', async () => {
    purge();
    timer = setInterval(purge, PURGE_INTERVAL_MS);
    timer.unref();
  });
  app.addHook('onClose', async () => clearInterval(timer));
}
