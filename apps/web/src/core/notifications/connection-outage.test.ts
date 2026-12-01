import { beforeEach, describe, expect, it } from 'vitest';

import {
  isConnectionToastShown,
  markConnectionToastShown,
  resetConnectionOutage,
} from './connection-outage';

describe('connection outage gate', () => {
  beforeEach(() => {
    resetConnectionOutage();
  });

  it('starts with no connection toast shown', () => {
    expect(isConnectionToastShown()).toBe(false);
  });

  it('remembers that a connection toast was shown', () => {
    markConnectionToastShown();

    expect(isConnectionToastShown()).toBe(true);
  });

  it('forgets it again on reset', () => {
    markConnectionToastShown();

    resetConnectionOutage();

    expect(isConnectionToastShown()).toBe(false);
  });

  it('is exported from the notifications index', async () => {
    const index = await import('./index');

    expect(index.isConnectionToastShown).toBe(isConnectionToastShown);
    expect(index.markConnectionToastShown).toBe(markConnectionToastShown);
    expect(index.resetConnectionOutage).toBe(resetConnectionOutage);
  });
});
