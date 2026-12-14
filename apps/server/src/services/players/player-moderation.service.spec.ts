import { describe, expect, it } from 'vitest';

import type { Server } from '@aegis/database';

import { PlayerListService } from './player-list.service';
import { PlayerModerationService } from './player-moderation.service';

describe('PlayerModerationService', () => {
  const service = new PlayerModerationService({
    playerList: new PlayerListService({ logger: { warn: () => undefined } }),
    backupRootDir: 'unused',
  });

  it.each(['nobody', '1.2.3.4\n5.6.7.8'])(
    'refuses the target %j before touching any file',
    async target => {
      await expect(
        service.addBan({ id: 'a' } as Server, { target, durationMinutes: 0 }),
      ).rejects.toMatchObject({ statusCode: 400, errorCode: 'VALIDATION_FAILED' });
    },
  );
});
