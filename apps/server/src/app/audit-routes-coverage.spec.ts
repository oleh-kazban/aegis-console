import type { RouteOptions } from 'fastify';
import { describe, expect, it } from 'vitest';

import { initDatabase } from '@aegis/database';

import { loadEnv } from '../config/env';

import { buildApp } from './app';

const S = '/api/v1/servers/:id';
const ST = '/api/v1/settings/steam';

/** Every state-changing core route and the action it records; `false` is a listed exception. */
const EXPECTED: Record<string, string | false> = {
  [`POST ${S}/start`]: 'serverStart',
  [`POST ${S}/stop`]: 'serverStop',
  [`POST ${S}/restart`]: 'serverRestart',
  [`POST ${S}/stop/cancel`]: 'serverStopCancel',
  [`POST ${S}/force-stop`]: 'serverForceStop',
  [`POST ${S}/update`]: 'serverUpdate',
  'POST /api/v1/servers': 'serverAdd',
  [`PATCH ${S}`]: 'serverEdit',
  [`DELETE ${S}`]: 'serverDelete',
  [`POST ${S}/validate-paths`]: false,
  'POST /api/v1/servers/disk-query-port': false,
  [`PUT ${S}/config/server-dz`]: 'configSave',
  [`POST ${S}/config/server-dz/bootstrap`]: 'configBootstrap',
  [`POST ${S}/config/server-dz/revisions/:revisionId/restore`]: 'configRestore',
  [`POST ${S}/config/battleye/sync`]: 'battleyeSync',
  [`POST ${S}/config/server-dz/sync`]: false,
  [`POST ${S}/config/server-dz/validate`]: false,
  [`POST ${S}/config/server-dz/lock`]: false,
  [`POST ${S}/config/server-dz/lock/heartbeat`]: false,
  [`POST ${S}/config/server-dz/lock/release`]: false,
  [`POST ${S}/mods`]: 'modAdd',
  [`POST ${S}/mods/batch`]: 'modAdd',
  [`POST ${S}/mods/import`]: 'modImport',
  [`PATCH ${S}/mods/:modId`]: 'modEdit',
  [`DELETE ${S}/mods/:modId`]: 'modDelete',
  [`PUT ${S}/mods/reorder`]: 'modReorder',
  [`POST ${S}/mods/:modId/download`]: 'modDownload',
  [`POST ${S}/mods/download-batch`]: 'modDownload',
  [`POST ${S}/mods/verify`]: 'modVerify',
  [`POST ${S}/mods/replace-real-folders`]: 'modReplaceFolders',
  [`POST ${S}/mods/check-updates`]: false,
  [`POST ${S}/backups`]: 'backupCreate',
  [`POST ${S}/backups/:backupId/restore`]: 'backupRestore',
  [`POST ${S}/wipe`]: 'serverWipe',
  [`POST ${S}/backups/delete`]: 'backupDelete',
  [`PUT ${S}/backups/retention`]: 'backupRetention',
  // The download it allows is recorded instead.
  [`POST ${S}/backups/:backupId/download-ticket`]: false,
  [`POST ${S}/broadcast`]: 'serverBroadcast',
  [`POST ${S}/players/:slot/kick`]: 'playerKick',
  [`POST ${S}/players/:slot/ban`]: 'playerBan',
  [`POST ${S}/bans`]: 'playerBan',
  [`DELETE ${S}/bans/:target`]: 'playerUnban',
  [`POST ${S}/whitelist`]: 'whitelistAdd',
  [`DELETE ${S}/whitelist/:playerId`]: 'whitelistRemove',
  [`POST ${S}/restart-schedules`]: 'scheduleAdd',
  [`PATCH ${S}/restart-schedules/:scheduleId`]: 'scheduleEdit',
  [`DELETE ${S}/restart-schedules/:scheduleId`]: 'scheduleDelete',
  [`PUT ${S}/logs/retention`]: 'logRetention',
  [`POST ${S}/logs/cleanup`]: 'logCleanup',
  [`POST ${S}/logs/archives/:fileName/restore`]: 'logArchiveRestore',
  [`DELETE ${S}/logs/archives/:fileName`]: 'logArchiveDelete',
  [`POST ${S}/logs/cleanup/preview`]: false,
  [`DELETE ${S}/logs/alerts`]: 'logAlertsClear',
  // The handler switches to moduleDisable or moduleAuto.
  [`PUT ${S}/modules/:moduleId`]: 'moduleEnable',
  [`PATCH ${ST}`]: 'steamSettings',
  [`POST ${ST}/session/clear`]: 'steamSessionClear',
  [`POST ${ST}/session/login`]: 'steamSignIn',
  [`POST ${ST}/challenge/respond`]: 'steamChallengeAnswer',
  [`POST ${ST}/challenge/abort`]: 'steamChallengeAbort',
  [`POST ${ST}/install`]: 'steamcmdInstall',
  [`POST ${ST}/diagnostics`]: false,
  [`POST ${ST}/detect`]: false,
  'POST /api/v1/workshop/lookup': false,
  'POST /api/v1/tasks/:taskId/cancel': 'taskCancel',
  'POST /api/v1/operators': 'operatorCreate',
  'PATCH /api/v1/operators/:id': 'operatorDisable',
  'POST /api/v1/operators/:id/reset-password': 'operatorResetPassword',
  'POST /api/v1/operators/:id/revoke-sessions': 'operatorRevokeSessions',
  'DELETE /api/v1/operators/:id/sessions/:sessionId': 'operatorSessionDelete',
  'DELETE /api/v1/operators/:id': 'operatorDelete',
  'POST /api/v1/setup/root': 'rootSetup',
  'POST /api/v1/auth/login': 'signIn',
  'POST /api/v1/auth/logout': false,
  'POST /api/v1/auth/refresh': false,
  'POST /api/v1/realtime/ticket': false,
};

/** Profile and session routes are mounted under more than one prefix. */
const OWN_ACCOUNT: [RegExp, string][] = [
  [/^PATCH \/api\/v1\/(auth\/)?profile\/?$/, 'profileEdit'],
  [/^PUT \/api\/v1\/(auth\/)?profile\/?$/, 'profileEdit'],
  [/^POST \/api\/v1\/(auth\/)?profile\/change-password$/, 'passwordChange'],
  [/^DELETE \/api\/v1\/.*sessions\/:id$/, 'sessionEnd'],
  [/^POST \/api\/v1\/.*sessions\/revoke-others$/, 'sessionsEndOthers'],
];

describe('audit declaration of every state-changing core route (AC-1, AC-2)', () => {
  it('declares exactly the specified action, or is a listed exception', async () => {
    const db = initDatabase({ dbPath: ':memory:' });
    const app = buildApp({
      config: loadEnv({
        SESSION_SECRET: 'test-session-secret-at-least-32-chars-long!',
        LOG_LEVEL: 'silent',
      }),
      db,
      modules: [],
    });
    const actual: Record<string, string | false | undefined> = {};
    app.addHook('onRoute', (route: RouteOptions) => {
      for (const method of [route.method].flat()) {
        if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) continue;
        const key = `${method} ${route.url.replace(/(?<=.)\/$/, '')}`;
        actual[key] = route.config?.audit;
      }
    });
    await app.ready();

    const expected = Object.fromEntries(
      Object.keys(actual).map(key => [
        key,
        OWN_ACCOUNT.find(([pattern]) => pattern.test(key))?.[1] ?? EXPECTED[key],
      ]),
    );
    expect(Object.values(actual)).not.toContain(undefined);
    expect(actual).toEqual(expected);
    expect(Object.keys(actual)).toEqual(expect.arrayContaining(Object.keys(EXPECTED)));

    await app.close();
    db.close();
  });
});
