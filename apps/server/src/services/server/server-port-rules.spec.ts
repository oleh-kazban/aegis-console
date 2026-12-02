import { describe, expect, it } from 'vitest';

import type { Server } from '@aegis/database';

import {
  findPortCollisionIssue,
  findServerFieldConflicts,
  MAX_QUERY_PORT,
  MIN_QUERY_PORT,
  pickAvailableQueryPort,
  resolveCreationPortConflict,
  resolveCreationPorts,
} from './server-port-rules';

const row = (fields: Pick<Server, 'id' | 'name' | 'gamePort' | 'queryPort' | 'rconPort'>) =>
  fields as Server;

const A = row({ id: 'id-a', name: 'A', gamePort: 2302, queryPort: 27016, rconPort: 2310 });
const B = row({ id: 'id-b', name: 'B', gamePort: 2402, queryPort: 27017, rconPort: 2410 });

describe('server-port-rules', () => {
  describe('findPortCollisionIssue', () => {
    it.each([2302, 27016, 2310])('finds port %s on the server that owns it', port => {
      expect(findPortCollisionIssue([A, B], port)).toEqual({
        message: `Port ${port} collides with existing server 'A' (ID: id-a)`,
        params: { port, occupiedBy: 'A', occupiedById: 'id-a' },
      });
    });

    it('returns null for a free port and for an empty list', () => {
      expect(findPortCollisionIssue([A, B], 3000)).toBeNull();
      expect(findPortCollisionIssue([], 2302)).toBeNull();
    });
  });

  describe('findServerFieldConflicts', () => {
    const free = { gamePort: 3000, queryPort: 3001, rconPort: 3002 };

    it('returns null when nothing conflicts', () => {
      expect(findServerFieldConflicts([A, B], { name: 'C', ...free })).toBeNull();
    });

    it('ignores the name check when the candidate has no name', () => {
      expect(findServerFieldConflicts([A], free)).toBeNull();
    });

    it('reports a name conflict as the primary error', () => {
      const conflict = findServerFieldConflicts([A], { name: 'A', ...free });

      expect(conflict).toEqual({
        errorCode: 'SERVER_NAME_CONFLICT',
        message: "Server with name 'A' already exists",
        params: { name: 'A' },
        fieldErrors: {
          name: {
            code: 'SERVER_NAME_CONFLICT',
            message: "Server with name 'A' already exists",
            params: { name: 'A' },
          },
        },
      });
    });

    it('reports the first colliding port as primary and one field error per colliding port', () => {
      const conflict = findServerFieldConflicts([A], {
        gamePort: 2302,
        queryPort: 3001,
        rconPort: 2310,
      });

      expect(conflict?.errorCode).toBe('SERVER_PORT_COLLISION');
      expect(conflict?.params).toEqual({ port: 2302, occupiedBy: 'A', occupiedById: 'id-a' });
      expect(Object.keys(conflict?.fieldErrors ?? {})).toEqual(['gamePort', 'rconPort']);
    });

    it('keeps the name conflict primary when ports collide as well', () => {
      const conflict = findServerFieldConflicts([A], {
        name: 'A',
        gamePort: 2302,
        queryPort: 3001,
        rconPort: 3002,
      });

      expect(conflict?.errorCode).toBe('SERVER_NAME_CONFLICT');
      expect(Object.keys(conflict?.fieldErrors ?? {}).sort()).toEqual(['gamePort', 'name']);
    });

    it('excludes the given server from the comparison', () => {
      expect(
        findServerFieldConflicts(
          [A],
          { name: 'A', gamePort: 2302, queryPort: 27016, rconPort: 2310 },
          'id-a',
        ),
      ).toBeNull();
    });
  });

  describe('pickAvailableQueryPort', () => {
    it('returns the minimum query port when nothing is occupied', () => {
      expect(pickAvailableQueryPort([], [])).toBe(MIN_QUERY_PORT);
    });

    it('skips ports used by servers and by the requested ports', () => {
      expect(pickAvailableQueryPort([A, B], [27018, 27019])).toBe(27020);
    });

    it('returns null when every port in the range is occupied', () => {
      const requested = Array.from(
        { length: MAX_QUERY_PORT - MIN_QUERY_PORT + 1 },
        (_unused, i) => MIN_QUERY_PORT + i,
      );

      expect(pickAvailableQueryPort([], requested)).toBeNull();
    });
  });

  describe('resolveCreationPortConflict', () => {
    const base = { name: 'C', gamePort: 3000, rconPort: 3002 };

    it('returns null when nothing conflicts', () => {
      expect(resolveCreationPortConflict([A], { ...base, queryPort: 3001 }, false)).toBeNull();
    });

    it('returns the database conflict unchanged when the query port is set and not self-colliding', () => {
      const conflict = resolveCreationPortConflict(
        [A],
        { ...base, name: 'A', queryPort: 3001 },
        false,
      );

      expect(conflict?.errorCode).toBe('SERVER_NAME_CONFLICT');
      expect(Object.keys(conflict?.fieldErrors ?? {})).toEqual(['name']);
    });

    it('reports a self-colliding serverDZ.cfg query port when nothing else conflicts', () => {
      const conflict = resolveCreationPortConflict([A], { ...base, queryPort: 3000 }, true);

      expect(conflict).toEqual({
        errorCode: 'SERVER_PORT_COLLISION',
        message: 'Port 3000 from serverDZ.cfg collides with requested gamePort or rconPort',
        params: { port: 3000 },
        fieldErrors: {
          queryPort: {
            code: 'SERVER_PORT_COLLISION',
            message: 'Port 3000 from serverDZ.cfg collides with requested gamePort or rconPort',
            params: { port: 3000 },
          },
        },
      });
    });

    it('merges the query port error into an existing database conflict and keeps its primary error', () => {
      const conflict = resolveCreationPortConflict(
        [A],
        { name: 'A', gamePort: 3000, rconPort: 3002, queryPort: 3000 },
        true,
      );

      expect(conflict?.errorCode).toBe('SERVER_NAME_CONFLICT');
      expect(conflict?.message).toBe("Server with name 'A' already exists");
      expect(Object.keys(conflict?.fieldErrors ?? {}).sort()).toEqual(['name', 'queryPort']);
    });

    it('reports an exhausted query port range when the query port is null', () => {
      const conflict = resolveCreationPortConflict([A], { ...base, queryPort: null }, false);

      expect(conflict).toEqual({
        errorCode: 'SERVER_PORT_COLLISION',
        message: `No available Steam query port in range ${MIN_QUERY_PORT}-${MAX_QUERY_PORT}`,
        params: {},
        fieldErrors: {
          queryPort: {
            code: 'SERVER_PORT_COLLISION',
            message: `No available Steam query port in range ${MIN_QUERY_PORT}-${MAX_QUERY_PORT}`,
            params: {},
          },
        },
      });
    });
  });

  describe('resolveCreationPorts', () => {
    const base = { name: 'C', gamePort: 3000, rconPort: 3002 };

    it('resolves to the candidate query port when nothing conflicts', () => {
      expect(resolveCreationPorts([A], { ...base, queryPort: 3001 }, false)).toEqual({
        conflict: null,
        queryPort: 3001,
      });
    });

    it('wraps a database conflict', () => {
      const result = resolveCreationPorts([A], { ...base, name: 'A', queryPort: 3001 }, false);

      expect(result.conflict?.errorCode).toBe('SERVER_NAME_CONFLICT');
    });

    it('wraps a self-colliding serverDZ.cfg query port as a conflict', () => {
      const result = resolveCreationPorts([A], { ...base, queryPort: 3000 }, true);

      expect(result.conflict?.fieldErrors.queryPort?.code).toBe('SERVER_PORT_COLLISION');
    });

    it('always returns a conflict when no query port is available', () => {
      const result = resolveCreationPorts([A], { ...base, queryPort: null }, false);

      expect(result.conflict?.message).toBe(
        `No available Steam query port in range ${MIN_QUERY_PORT}-${MAX_QUERY_PORT}`,
      );
    });
  });
});
