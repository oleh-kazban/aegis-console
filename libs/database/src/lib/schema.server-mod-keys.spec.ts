import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';

import { serverModKeys, serverMods, servers } from './schema';

describe('serverModKeys schema', () => {
  it('cascades deletes from both the server and the mod it belongs to', () => {
    const references = getTableConfig(serverModKeys).foreignKeys.map(fk => {
      const ref = fk.reference();
      return {
        from: ref.columns.map(c => c.name),
        table: getTableConfig(ref.foreignTable).name,
        to: ref.foreignColumns.map(c => c.name),
        onDelete: fk.onDelete,
      };
    });

    expect(references).toEqual(
      expect.arrayContaining([
        {
          from: ['server_id'],
          table: getTableConfig(servers).name,
          to: ['id'],
          onDelete: 'cascade',
        },
        {
          from: ['mod_id'],
          table: getTableConfig(serverMods).name,
          to: ['id'],
          onDelete: 'cascade',
        },
      ]),
    );
    expect(references).toHaveLength(2);
  });
});
