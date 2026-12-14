import type { FastifyInstance } from 'fastify';

import type { DatabaseInstance } from '@aegis/database';

import { PlayerListService, type PlayerRconFactory } from '../services/players/player-list.service';
import { PlayerModerationService } from '../services/players/player-moderation.service';
import { PlayerRosterService } from '../services/players/player-roster.service';
import { PlayerTracker } from '../services/players/player-tracker';
import { PlayerWhitelistService } from '../services/players/player-whitelist.service';
import { RptIdentityReader } from '../services/players/rpt-identity-reader';

/** Player lists, moderation, whitelist and the background tracking of seen players. */
export function registerPlayerServices(
  app: FastifyInstance,
  { db }: DatabaseInstance,
  { backupRootDir, rcon }: { backupRootDir: string; rcon?: PlayerRconFactory },
): void {
  const roster = new PlayerRosterService({ db });
  const playerList = new PlayerListService({ rcon, roster, logger: app.log });
  app.decorate('playerList', playerList);
  app.decorate('playerRoster', roster);
  app.decorate('playerModeration', new PlayerModerationService({ playerList, backupRootDir }));
  app.decorate('playerWhitelist', new PlayerWhitelistService({ backupRootDir }));
  const playerTracker = new PlayerTracker({
    listServers: () => app.serverService.list(),
    getServer: id => app.serverService.get(id),
    poll: server => playerList.get(server),
    reader: new RptIdentityReader({ db, roster, logger: app.log }),
    roster,
    logger: app.log,
  });
  app.decorate('playerTracker', playerTracker);

  app.addHook('onListen', async () => {
    playerTracker.start();
  });
  app.addHook('onClose', async () => {
    await playerTracker.stop();
    playerList.close();
  });
}
