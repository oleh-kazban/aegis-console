import { z } from 'zod';

import {
  type AddWhitelistEntriesRequestDto,
  type AddWhitelistEntriesResponseDto,
  addWhitelistEntriesResponseSchema,
  type BanPlayerRequestDto,
  type BanPlayerResponseDto,
  banPlayerResponseSchema,
  type BroadcastRequestDto,
  type BroadcastResponseDto,
  broadcastResponseSchema,
  type CreateServerBanRequestDto,
  type CreateServerBanResponseDto,
  createServerBanResponseSchema,
  type CreateServerDto,
  type CreateServerResponseDto,
  createServerResponseSchema,
  type DeleteLogArchiveResponseDto,
  deleteLogArchiveResponseSchema,
  type DiskQueryPortRequestDto,
  type DiskQueryPortResponseDto,
  diskQueryPortResponseSchema,
  type KickPlayerRequestDto,
  type KickPlayerResponseDto,
  kickPlayerResponseSchema,
  type LaunchCommandPreviewDto,
  launchCommandPreviewSchema,
  type LogCleanupPreviewDto,
  logCleanupPreviewSchema,
  type LogCleanupSummaryDto,
  logCleanupSummarySchema,
  type LogRetentionPolicyDto,
  logRetentionPolicySchema,
  type RemoveServerBanResponseDto,
  removeServerBanResponseSchema,
  type RemoveWhitelistEntryResponseDto,
  removeWhitelistEntryResponseSchema,
  type RestoreLogArchiveResponseDto,
  restoreLogArchiveResponseSchema,
  type ServerAdmEventsQueryDto,
  type ServerAdmEventsResponseDto,
  serverAdmEventsResponseSchema,
  type ServerDetailDto,
  serverDetailSchema,
  type ServerLogAlertsResponseDto,
  serverLogAlertsResponseSchema,
  type ServerLogArchivesResponseDto,
  serverLogArchivesResponseSchema,
  type ServerLogFilesResponseDto,
  serverLogFilesResponseSchema,
  type ServerLogKind,
  type ServerLogSearchQueryDto,
  type ServerLogSearchResponseDto,
  serverLogSearchResponseSchema,
  type ServerLogStorageDto,
  serverLogStorageSchema,
  type ServerLogSummaryResponseDto,
  serverLogSummaryResponseSchema,
  type ServerLogTailDto,
  serverLogTailSchema,
  type ServerPlayersDto,
  serverPlayersSchema,
  type ServerQueryDto,
  serverQuerySchema,
  type ServerSummaryDto,
  serverSummarySchema,
  type ServerTelemetryDto,
  serverTelemetrySchema,
  type ServerUpdateStatusDto,
  serverUpdateStatusSchema,
  type StopServerRequestDto,
  type TaskAcceptedResponseDto,
  taskAcceptedResponseSchema,
  type TriggerServerUpdateDto,
  type UpdateLogRetentionPolicyDto,
  type UpdateServerDto,
  type ValidateServerPathsRequestDto,
  type ValidateServerPathsResponseDto,
  validateServerPathsResponseSchema,
} from '@aegis/api-contracts';

import { type HttpClient } from '../http-client';

const serverSummaryListSchema = z.array(serverSummarySchema);
const deleteResponseSchema = z.object({ success: z.boolean() });

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs.length > 0 ? `?${qs}` : '';
}

function parseAttachmentFileName(contentDisposition: string | null, fallback: string): string {
  if (!contentDisposition) {
    return fallback;
  }
  const match = /filename="([^"]+)"/i.exec(contentDisposition);
  return match?.[1] ?? fallback;
}

export function createServersEndpoint(client: HttpClient) {
  return {
    list: (): Promise<ServerSummaryDto[]> => client.get('/api/v1/servers', serverSummaryListSchema),

    get: (id: string): Promise<ServerDetailDto> =>
      client.get(`/api/v1/servers/${id}`, serverDetailSchema),

    create: (dto: CreateServerDto): Promise<CreateServerResponseDto> =>
      client.post('/api/v1/servers', createServerResponseSchema, dto),

    readDiskQueryPort: (dto: DiskQueryPortRequestDto): Promise<DiskQueryPortResponseDto> =>
      client.post('/api/v1/servers/disk-query-port', diskQueryPortResponseSchema, dto),

    update: (id: string, dto: UpdateServerDto): Promise<ServerDetailDto> =>
      client.patch(`/api/v1/servers/${id}`, serverDetailSchema, dto),

    delete: (id: string): Promise<{ success: boolean }> =>
      client.delete(`/api/v1/servers/${id}`, deleteResponseSchema),

    validatePaths: (
      id: string,
      dto?: ValidateServerPathsRequestDto,
    ): Promise<ValidateServerPathsResponseDto> =>
      client.post(`/api/v1/servers/${id}/validate-paths`, validateServerPathsResponseSchema, dto),

    /** Available log files of `:kind` in the server's profiles directory, newest first (DSM-00117). */
    listLogFiles: (
      id: string,
      kind: ServerLogKind,
      options?: { signal?: AbortSignal },
    ): Promise<ServerLogFilesResponseDto> =>
      client.get(`/api/v1/servers/${id}/logs/${kind}/files`, serverLogFilesResponseSchema, {
        signal: options?.signal,
      }),

    /**
     * End of the newest (or selected historical) log file (DSM-00206, DSM-00117): last lines with
     * line numbers and the byte `offset` to continue from on the SSE stream.
     */
    getLog: (
      id: string,
      kind: ServerLogKind,
      options?: { file?: string; signal?: AbortSignal },
    ): Promise<ServerLogTailDto> =>
      client.get(
        `/api/v1/servers/${id}/logs/${kind}${buildQueryString({ file: options?.file })}`,
        serverLogTailSchema,
        { signal: options?.signal },
      ),

    /** Server-side reverse-chunk search across the newest or selected log file (DSM-00117). */
    searchLog: (
      id: string,
      kind: ServerLogKind,
      query: ServerLogSearchQueryDto,
      options?: { signal?: AbortSignal },
    ): Promise<ServerLogSearchResponseDto> =>
      client.get(
        `/api/v1/servers/${id}/logs/${kind}/search${buildQueryString({
          file: query.file,
          q: query.q,
          mode: query.mode,
          caseSensitive: query.caseSensitive,
          severity: query.severity,
          context: query.context,
          limit: query.limit,
        })}`,
        serverLogSearchResponseSchema,
        { signal: options?.signal },
      ),

    /** Deduplicated error/warning groups and boot/crash diagnostics for the selected file (Tier 2). */
    getLogSummary: (
      id: string,
      kind: ServerLogKind,
      options?: { file?: string; signal?: AbortSignal },
    ): Promise<ServerLogSummaryResponseDto> =>
      client.get(
        `/api/v1/servers/${id}/logs/${kind}/summary${buildQueryString({ file: options?.file })}`,
        serverLogSummaryResponseSchema,
        { signal: options?.signal },
      ),

    /** Structured DayZ `.ADM` events (combat, sessions, building/raids, chat), newest first (Tier 2). */
    getAdmEvents: (
      id: string,
      query?: ServerAdmEventsQueryDto,
      options?: { signal?: AbortSignal },
    ): Promise<ServerAdmEventsResponseDto> =>
      client.get(
        `/api/v1/servers/${id}/logs/adm/events${buildQueryString({
          file: query?.file,
          types: query?.types,
          player: query?.player,
          limit: query?.limit,
        })}`,
        serverAdmEventsResponseSchema,
        { signal: options?.signal },
      ),

    /** Downloads the full newest or selected log file as a Blob (DSM-00211). */
    downloadLog: async (
      id: string,
      kind: ServerLogKind,
      options?: { file?: string; signal?: AbortSignal },
    ): Promise<{ blob: Blob; fileName: string }> => {
      const { blob, contentDisposition } = await client.getBlob(
        `/api/v1/servers/${id}/logs/${kind}/download${buildQueryString({ file: options?.file })}`,
        { signal: options?.signal },
      );
      return {
        blob,
        fileName: parseAttachmentFileName(contentDisposition, options?.file ?? `${kind}.log`),
      };
    },

    /** Downloads a redacted incident snapshot (RPT + Script + Crash tails + metadata) (Tier 2). */
    downloadIncidentSnapshot: async (
      id: string,
      options?: { signal?: AbortSignal },
    ): Promise<{ blob: Blob; fileName: string }> => {
      const { blob, contentDisposition } = await client.getBlob(
        `/api/v1/servers/${id}/logs/incident-export`,
        { signal: options?.signal },
      );
      return {
        blob,
        fileName: parseAttachmentFileName(contentDisposition, 'incident-snapshot.txt'),
      };
    },

    /** Recent in-memory log alerts detected by ServerLogMonitor, newest first (Tier 3). */
    getLogAlerts: (
      id: string,
      options?: { signal?: AbortSignal },
    ): Promise<ServerLogAlertsResponseDto> =>
      client.get(`/api/v1/servers/${id}/logs/alerts`, serverLogAlertsResponseSchema, {
        signal: options?.signal,
      }),

    /** Clears in-memory log alerts for a server (Tier 3). */
    clearLogAlerts: (id: string): Promise<ServerLogAlertsResponseDto> =>
      client.delete(`/api/v1/servers/${id}/logs/alerts`, serverLogAlertsResponseSchema),

    /** Live size and file-count breakdown for DayZ logs, crash dumps, and archives (DSM-00383). */
    getLogStorage: (id: string, options?: { signal?: AbortSignal }): Promise<ServerLogStorageDto> =>
      client.get(`/api/v1/servers/${id}/logs/storage`, serverLogStorageSchema, {
        signal: options?.signal,
      }),

    /** Per-server DayZ log retention and archiving policy (DSM-00384). */
    getLogRetention: (
      id: string,
      options?: { signal?: AbortSignal },
    ): Promise<LogRetentionPolicyDto> =>
      client.get(`/api/v1/servers/${id}/logs/retention`, logRetentionPolicySchema, {
        signal: options?.signal,
      }),

    /** Updates the per-server DayZ log retention and archiving policy (DSM-00384). */
    updateLogRetention: (
      id: string,
      dto: UpdateLogRetentionPolicyDto,
    ): Promise<LogRetentionPolicyDto> =>
      client.put(`/api/v1/servers/${id}/logs/retention`, logRetentionPolicySchema, dto),

    /** Dry-run preview of logs, crash dumps, and archives eligible for cleanup (DSM-00383). */
    previewLogCleanup: (
      id: string,
      dto?: UpdateLogRetentionPolicyDto,
    ): Promise<LogCleanupPreviewDto> =>
      client.post(`/api/v1/servers/${id}/logs/cleanup/preview`, logCleanupPreviewSchema, dto),

    /** Executes log archiving and pruning immediately for a server (DSM-00384). */
    runLogCleanup: (id: string): Promise<LogCleanupSummaryDto> =>
      client.post(`/api/v1/servers/${id}/logs/cleanup`, logCleanupSummarySchema),

    /** Lists historical daily `.zip` log archives for a server, newest first (DSM-00385). */
    listLogArchives: (
      id: string,
      options?: { signal?: AbortSignal },
    ): Promise<ServerLogArchivesResponseDto> =>
      client.get(`/api/v1/servers/${id}/logs/archives`, serverLogArchivesResponseSchema, {
        signal: options?.signal,
      }),

    /** Downloads a historical daily `.zip` log archive (DSM-00385). */
    downloadLogArchive: async (
      id: string,
      fileName: string,
      options?: { signal?: AbortSignal },
    ): Promise<{ blob: Blob; fileName: string }> => {
      const { blob, contentDisposition } = await client.getBlob(
        `/api/v1/servers/${id}/logs/archives/${encodeURIComponent(fileName)}/download`,
        { signal: options?.signal },
      );
      return {
        blob,
        fileName: parseAttachmentFileName(contentDisposition, fileName),
      };
    },

    /** Restores logs from a historical `.zip` archive back into `profiles/` without deleting the archive. */
    restoreLogArchive: (id: string, fileName: string): Promise<RestoreLogArchiveResponseDto> =>
      client.post(
        `/api/v1/servers/${id}/logs/archives/${encodeURIComponent(fileName)}/restore`,
        restoreLogArchiveResponseSchema,
      ),

    /** Deletes a single historical log archive (DSM-00385). */
    deleteLogArchive: (id: string, fileName: string): Promise<DeleteLogArchiveResponseDto> =>
      client.delete(
        `/api/v1/servers/${id}/logs/archives/${encodeURIComponent(fileName)}`,
        deleteLogArchiveResponseSchema,
      ),

    /** Builds the SSE stream URL for live tailing (authenticated via single-use ticket). */
    getLogStreamUrl: (
      id: string,
      kind: ServerLogKind,
      params: { ticket: string; file?: string; from?: number },
    ): string =>
      client.buildUrl(
        `/api/v1/servers/${id}/logs/${kind}/stream${buildQueryString({
          ticket: params.ticket,
          file: params.file,
          from: params.from,
        })}`,
      ),

    getLaunchCommand: (id: string): Promise<LaunchCommandPreviewDto> =>
      client.get(`/api/v1/servers/${id}/launch-command`, launchCommandPreviewSchema),

    /** Live A2S info of a running server, or why there is none (DSM-00190). */
    getQuery: (id: string): Promise<ServerQueryDto> =>
      client.get(`/api/v1/servers/${id}/query`, serverQuerySchema),

    /** Players connected to a running server, or why the list is unavailable (DSM-00194). */
    getPlayers: (id: string): Promise<ServerPlayersDto> =>
      client.get(`/api/v1/servers/${id}/players`, serverPlayersSchema),

    /** Sends a message to all players over RCON (DSM-00196). */
    broadcast: (id: string, dto: BroadcastRequestDto): Promise<BroadcastResponseDto> =>
      client.post(`/api/v1/servers/${id}/broadcast`, broadcastResponseSchema, dto),

    /** Kicks a connected player by RCON slot (DSM-00197). */
    kickPlayer: (
      id: string,
      slot: number,
      dto: KickPlayerRequestDto,
    ): Promise<KickPlayerResponseDto> =>
      client.post(`/api/v1/servers/${id}/players/${slot}/kick`, kickPlayerResponseSchema, dto),

    /** Bans a connected player by RCON slot (DSM-00198). */
    banPlayer: (
      id: string,
      slot: number,
      dto: BanPlayerRequestDto,
    ): Promise<BanPlayerResponseDto> =>
      client.post(`/api/v1/servers/${id}/players/${slot}/ban`, banPlayerResponseSchema, dto),

    /** Adds an offline ban by GUID or IP to `bans.txt` and reloads RCON if running (DSM-00199). */
    addBan: (id: string, dto: CreateServerBanRequestDto): Promise<CreateServerBanResponseDto> =>
      client.post(`/api/v1/servers/${id}/bans`, createServerBanResponseSchema, dto),

    /** Lifts a ban by GUID or IP from `bans.txt` and reloads RCON if running (DSM-00199). */
    removeBan: (id: string, target: string): Promise<RemoveServerBanResponseDto> =>
      client.delete(
        `/api/v1/servers/${id}/bans/${encodeURIComponent(target)}`,
        removeServerBanResponseSchema,
      ),

    /** Appends one or more Steam64 / Bohemia UID entries to `whitelist.txt` (DSM-00204). */
    addWhitelistEntries: (
      id: string,
      dto: AddWhitelistEntriesRequestDto,
    ): Promise<AddWhitelistEntriesResponseDto> =>
      client.post(`/api/v1/servers/${id}/whitelist`, addWhitelistEntriesResponseSchema, dto),

    /** Removes a player ID from `whitelist.txt` while preserving comments (DSM-00204). */
    removeWhitelistEntry: (
      id: string,
      playerId: string,
    ): Promise<RemoveWhitelistEntryResponseDto> =>
      client.delete(
        `/api/v1/servers/${id}/whitelist/${encodeURIComponent(playerId)}`,
        removeWhitelistEntryResponseSchema,
      ),

    /** The latest CPU and memory samples of a running server (DSM-00177, DSM-00178). */
    getTelemetry: (id: string): Promise<ServerTelemetryDto> =>
      client.get(`/api/v1/servers/${id}/telemetry`, serverTelemetrySchema),

    /** Starts the server process (DSM-00162); resolves with the server as `starting`. */
    start: (id: string): Promise<ServerDetailDto> =>
      client.post(`/api/v1/servers/${id}/start`, serverDetailSchema),

    /**
     * Graceful stop (DSM-00163): now, or after `delaySec` with an in-game warning (DSM-00167).
     * Resolves with the server `stopping`, or still `running` with a `pendingStop`.
     */
    stop: (id: string, dto?: StopServerRequestDto): Promise<ServerDetailDto> =>
      client.post(`/api/v1/servers/${id}/stop`, serverDetailSchema, dto),

    /**
     * Graceful stop, then start (DSM-00168): now, or after `delaySec` with an in-game warning.
     * Resolves once the stop is requested (`stopping`, or `running` with a `pendingStop`), with
     * `restartRequested: true`; the start follows when the process has exited.
     */
    restart: (id: string, dto?: StopServerRequestDto): Promise<ServerDetailDto> =>
      client.post(`/api/v1/servers/${id}/restart`, serverDetailSchema, dto),

    /** Cancels a pending delayed stop or restart (DSM-00167). */
    cancelStop: (id: string): Promise<ServerDetailDto> =>
      client.post(`/api/v1/servers/${id}/stop/cancel`, serverDetailSchema),

    /** Kills the process tree without a save flush (DSM-00162); resolves with the server `stopped`. */
    forceStop: (id: string): Promise<ServerDetailDto> =>
      client.post(`/api/v1/servers/${id}/force-stop`, serverDetailSchema),

    /** Checks local DayZ server buildid against latest Steam branch buildid (DSM-00377). */
    getUpdateStatus: (
      id: string,
      options?: { refresh?: boolean; signal?: AbortSignal },
    ): Promise<ServerUpdateStatusDto> =>
      client.get(
        `/api/v1/servers/${id}/update-status${options?.refresh ? '?refresh=true' : ''}`,
        serverUpdateStatusSchema,
        { signal: options?.signal, timeoutMs: 120_000 },
      ),

    /** Starts a stopped-only SteamCMD DayZ server update or file integrity verification (DSM-00378). */
    triggerUpdate: (id: string, dto: TriggerServerUpdateDto): Promise<TaskAcceptedResponseDto> =>
      client.post(`/api/v1/servers/${id}/update`, taskAcceptedResponseSchema, dto),
  };
}
