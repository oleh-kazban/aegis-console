import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

import {
  type ModuleRoutes,
  parseAdmLine,
  requireAdmin,
  sendApiError,
  sendServiceFailure,
  servers,
  ServiceError,
} from '@aegis/module-api/server';

import { fixtureNameSchema } from '../contracts';

const UPLOAD_LIMIT_BYTES = 2 * 1024 * 1024;
const SAMPLE_ADM_LINE = '10:00:00 | Player "Fixture" is connected (id=fixture)';

const itemIdSchema = z.uuid();

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

const unknownItem = () => new ServiceError(404, 'FIXTURE_ACTION_FAILED', 'The item is unknown.');

/** An item is one file with a UUID name in the module's data folder. */
export const appRoutes: ModuleRoutes = async (app, { dataDir }) => {
  async function items() {
    const names = await readdir(dataDir).catch((error: unknown) => {
      if (isMissing(error)) return [];
      throw error;
    });
    const ids = names
      .filter(name => itemIdSchema.safeParse(name).success)
      .sort((a, b) => a.localeCompare(b));
    return { count: ids.length, ids };
  }

  async function add(content: Buffer | string) {
    await mkdir(dataDir, { recursive: true });
    await writeFile(path.join(dataDir, randomUUID()), content);
    return items();
  }

  /** Runs a file action on a known item; the id is checked before any path is built. */
  async function onItem<T>(params: unknown, action: (file: string) => Promise<T>): Promise<T> {
    const parsed = itemIdSchema.safeParse((params as { itemId: string }).itemId);
    if (!parsed.success) throw unknownItem();
    return action(path.join(dataDir, parsed.data)).catch((error: unknown) => {
      throw isMissing(error) ? unknownItem() : error;
    });
  }

  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer' },
    (_request, body, done) => done(null, body),
  );

  app.get('/items', items);

  app.post('/items', async (_request, reply) => reply.status(201).send(await add('')));

  app.post('/items/upload', { bodyLimit: UPLOAD_LIMIT_BYTES }, async (request, reply) => {
    if (!Buffer.isBuffer(request.body)) {
      return sendApiError(reply, 400, 'VALIDATION_FAILED', 'A binary body is required.');
    }
    return reply.status(201).send(await add(request.body));
  });

  app.get('/items/:itemId/file', async (request, reply) => {
    try {
      const content = await onItem(request.params, file => readFile(file));
      return reply.type('application/octet-stream').send(content);
    } catch (error) {
      return sendServiceFailure(reply, error);
    }
  });

  app.delete('/items/:itemId', { onRequest: requireAdmin }, async (request, reply) => {
    try {
      await onItem(request.params, file => unlink(file));
      return reply.status(204).send();
    } catch (error) {
      return sendServiceFailure(reply, error);
    }
  });

  app.post('/fail', async (_request, reply) =>
    sendApiError(reply, 409, 'FIXTURE_ACTION_FAILED', 'The fixture action did not complete.'),
  );

  app.put('/name', async (request, reply) => {
    const body = fixtureNameSchema.safeParse(request.body);
    if (!body.success) {
      return sendApiError(reply, 400, 'VALIDATION_FAILED', 'A name is required.');
    }
    if (body.data.name.toLowerCase() === 'taken') {
      return sendApiError(reply, 409, 'FIXTURE_NAME_TAKEN', 'The name is already used.');
    }
    return body.data;
  });
};

export const routes: ModuleRoutes = async (app, { db, inactiveMapLayerIds }) => {
  app.get('/summary', async (request, reply) => {
    const { id } = request.params as { id: string };
    const server = db.select().from(servers).where(eq(servers.id, id)).get();
    if (!server) return sendApiError(reply, 404, 'SERVER_NOT_FOUND', 'The server was not found.');
    return {
      serverName: server.name,
      inactiveLayerIds: [...inactiveMapLayerIds(server)],
      admEvent: parseAdmLine(SAMPLE_ADM_LINE, 1),
    };
  });
};
