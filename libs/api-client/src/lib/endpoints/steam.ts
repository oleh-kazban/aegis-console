import { z } from 'zod';

import {
  type SteamChallengeAbortDto,
  type SteamChallengeResponseDto,
  type SteamCmdDetectResponseDto,
  steamCmdDetectResponseSchema,
  type SteamCmdHealthDto,
  steamCmdHealthSchema,
  type SteamCmdInstallResultDto,
  steamCmdInstallResultSchema,
  type SteamDiagnosticsResultDto,
  steamDiagnosticsResultSchema,
  type SteamSettingsDto,
  steamSettingsSchema,
  type UpdateSteamSettingsDto,
} from '@aegis/api-contracts';

import { type HttpClient } from '../http-client';

// SteamCMD logins and diagnostics run a child process that can take a while.
export const STEAMCMD_TIMEOUT_MS = 120_000;

const sessionClearResponseSchema = z.object({
  success: z.boolean(),
  message: z.string().optional(),
});

const challengeActionResponseSchema = z.object({
  success: z.boolean(),
  message: z.string().optional(),
});

export function createSteamEndpoint(client: HttpClient) {
  return {
    getSettings: (): Promise<SteamSettingsDto> =>
      client.get('/api/v1/settings/steam', steamSettingsSchema),

    updateSettings: (dto: UpdateSteamSettingsDto): Promise<SteamSettingsDto> =>
      client.patch('/api/v1/settings/steam', steamSettingsSchema, dto),

    clearSession: (): Promise<{ success: boolean; message?: string }> =>
      client.post('/api/v1/settings/steam/session/clear', sessionClearResponseSchema),

    loginSession: (): Promise<{ success: boolean; message?: string }> =>
      client.post('/api/v1/settings/steam/session/login', sessionClearResponseSchema, undefined, {
        timeoutMs: STEAMCMD_TIMEOUT_MS,
      }),

    respondChallenge: (
      dto: SteamChallengeResponseDto,
    ): Promise<{ success: boolean; message?: string }> =>
      client.post('/api/v1/settings/steam/challenge/respond', challengeActionResponseSchema, dto),

    abortChallenge: (
      dto: SteamChallengeAbortDto,
    ): Promise<{ success: boolean; message?: string }> =>
      client.post('/api/v1/settings/steam/challenge/abort', challengeActionResponseSchema, dto),

    runDiagnostics: (): Promise<SteamDiagnosticsResultDto> =>
      client.post('/api/v1/settings/steam/diagnostics', steamDiagnosticsResultSchema, undefined, {
        timeoutMs: STEAMCMD_TIMEOUT_MS,
      }),

    getHealth: (): Promise<SteamCmdHealthDto> =>
      client.get('/api/v1/settings/steam/health', steamCmdHealthSchema),

    detectSteamCmd: (): Promise<SteamCmdDetectResponseDto> =>
      client.post('/api/v1/settings/steam/detect', steamCmdDetectResponseSchema),

    installSteamCmd: (): Promise<SteamCmdInstallResultDto> =>
      client.post('/api/v1/settings/steam/install', steamCmdInstallResultSchema, undefined, {
        timeoutMs: STEAMCMD_TIMEOUT_MS,
      }),
  };
}
