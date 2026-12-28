import path from 'node:path';

import { loadEnv } from './env';

describe('default data folder under test', () => {
  it('resolves outside the workspace, so no spec can reach the real manager-data', () => {
    const workspace = path.resolve(__dirname, '../../../..');

    const relative = path.relative(workspace, loadEnv({}).DSM_DATA_DIR);

    expect(relative.startsWith('..') || path.isAbsolute(relative)).toBe(true);
  });
});
