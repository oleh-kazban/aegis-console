import os from 'node:os';
import { describe, expect, it } from 'vitest';

import { nodeHostProbe } from './host-probe';

describe('nodeHostProbe', () => {
  it('reads the cores, the CPU counters and the memory of this machine', () => {
    expect(nodeHostProbe.cpuCount()).toBeGreaterThanOrEqual(1);
    const times = nodeHostProbe.cpuTimes();
    expect(times.total).toBeGreaterThanOrEqual(times.idle);
    expect(nodeHostProbe.memory().total).toBe(os.totalmem());
  });

  it('reads the space of the volume that holds a path', async () => {
    const disk = await nodeHostProbe.disk(os.tmpdir());
    expect(disk?.total).toBeGreaterThan(0);
    expect(disk?.free).toBeLessThanOrEqual(disk?.total ?? 0);
  });

  it('returns null for a path that does not exist', async () => {
    expect(await nodeHostProbe.disk(`${os.tmpdir()}/aegis-no-such-folder/x`)).toBeNull();
  });
});
