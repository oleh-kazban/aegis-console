import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type {
  SaveServerDzConfigResponseDto,
  ServerDzConfigResponseDto,
} from '@aegis/api-contracts';

import { useConfigEditSession } from './useConfigEditSession';

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      serverConfig: {
        getServerDzConfig: vi.fn(),
        syncServerDzConfig: vi.fn(),
        saveServerDzConfig: vi.fn(),
        restoreConfigRevision: vi.fn(),
        acquireConfigLock: vi.fn(),
        heartbeatConfigLock: vi.fn(),
        releaseConfigLock: vi.fn(),
      },
    },
  };
});

const SERVER_ID = '22222222-2222-4222-8222-222222222222';
const HASH = 'a'.repeat(64);

const config: ServerDzConfigResponseDto = {
  exists: true,
  content: 'hostname = "Test";',
  contentHash: HASH,
  eol: 'lf',
  hasBom: false,
  sizeBytes: 18,
  projection: {
    missionTemplate: 'dayzOffline.chernarusplus',
    steamQueryPort: 27016,
    maxPlayers: 60,
  },
  serverRunning: false,
  lock: null,
  latestRevision: null,
};

const saveResponse: SaveServerDzConfigResponseDto = {
  contentHash: 'b'.repeat(64),
  projection: {
    missionTemplate: 'dayzOffline.chernarusplus',
    steamQueryPort: 27016,
    maxPlayers: 60,
  },
  diagnostics: [],
  revision: {
    id: '33333333-3333-4333-8333-333333333333',
    source: 'editor',
    authorUserId: 'usr-1',
    authorName: 'admin',
    contentHash: 'b'.repeat(64),
    createdAt: '2026-11-14T12:00:00.000Z',
  },
};
const REVISION_ID = '11111111-1111-4111-8111-111111111111';

function renderSession() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useConfigEditSession({ serverId: SERVER_ID, serverName: 'Test' }), {
    wrapper,
  });
}

describe('useConfigEditSession guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.serverConfig.syncServerDzConfig).mockResolvedValue(config);
    vi.mocked(apiClient.serverConfig.getServerDzConfig).mockResolvedValue(config);
    vi.mocked(apiClient.serverConfig.acquireConfigLock).mockResolvedValue({
      holderUserId: 'usr-1',
      holderName: 'admin',
      acquiredAt: '2026-11-14T12:00:00.000Z',
      expiresAt: '2026-11-14T12:05:00.000Z',
      heldByYou: true,
    });
    vi.mocked(apiClient.serverConfig.heartbeatConfigLock).mockResolvedValue({
      holderUserId: 'usr-1',
      holderName: 'admin',
      acquiredAt: '2026-11-14T12:00:00.000Z',
      expiresAt: '2026-11-14T12:05:00.000Z',
      heldByYou: true,
    });
    vi.mocked(apiClient.serverConfig.releaseConfigLock).mockResolvedValue({ released: true });
  });

  it('save reports false and sends nothing when no edit session is open', async () => {
    const { result } = renderSession();
    await waitFor(() => expect(result.current.configQuery.data).toBeDefined());

    let saved: boolean | void = true;
    await act(async () => {
      saved = await result.current.save();
    });

    expect(saved).toBe(false);
    expect(apiClient.serverConfig.saveServerDzConfig).not.toHaveBeenCalled();
  });

  it('starting an edit while already editing reports false and takes no second lock', async () => {
    const { result } = renderSession();
    await waitFor(() => expect(result.current.configQuery.data).toBeDefined());
    await act(async () => {
      await result.current.beginEditing();
    });
    await waitFor(() => expect(result.current.session.status).toBe('editing'));
    expect(apiClient.serverConfig.acquireConfigLock).toHaveBeenCalledTimes(1);

    let started: boolean | void = true;
    await act(async () => {
      started = await result.current.takeOver();
    });

    expect(started).toBe(false);
    expect(apiClient.serverConfig.acquireConfigLock).toHaveBeenCalledTimes(1);
  });

  describe('boolean results for the confirmation dialogs', () => {
    async function startEditing() {
      const hook = renderSession();
      await waitFor(() => expect(hook.result.current.configQuery.data).toBeDefined());
      await act(async () => {
        await hook.result.current.beginEditing();
      });
      await waitFor(() => expect(hook.result.current.session.status).toBe('editing'));
      return hook;
    }

    it('takeOver resolves true on success and false when the lock cannot be taken', async () => {
      const first = renderSession();
      await waitFor(() => expect(first.result.current.configQuery.data).toBeDefined());
      let taken: boolean | undefined;
      await act(async () => {
        taken = await first.result.current.takeOver();
      });
      expect(taken).toBe(true);
      first.unmount();

      vi.mocked(apiClient.serverConfig.acquireConfigLock).mockRejectedValueOnce(
        new Error('Locked'),
      );
      const second = renderSession();
      await waitFor(() => expect(second.result.current.configQuery.data).toBeDefined());
      await act(async () => {
        taken = await second.result.current.takeOver();
      });
      expect(taken).toBe(false);
    });

    it("reports the 'takeover' pending action while takeOver runs", async () => {
      const pending: {
        resolve?: (value: {
          holderUserId: string;
          holderName: string;
          acquiredAt: string;
          expiresAt: string;
          heldByYou: boolean;
        }) => void;
      } = {};
      vi.mocked(apiClient.serverConfig.acquireConfigLock).mockReturnValueOnce(
        new Promise(done => {
          pending.resolve = done;
        }),
      );
      const { result } = renderSession();
      await waitFor(() => expect(result.current.configQuery.data).toBeDefined());

      let run: Promise<boolean> | undefined;
      act(() => {
        run = result.current.takeOver();
      });
      await waitFor(() => expect(result.current.pendingAction).toBe('takeover'));

      await act(async () => {
        pending.resolve?.({
          holderUserId: 'usr-1',
          holderName: 'admin',
          acquiredAt: '2026-11-14T12:00:00.000Z',
          expiresAt: '2026-11-14T12:05:00.000Z',
          heldByYou: true,
        });
        await run;
      });
      expect(result.current.pendingAction).toBeNull();
    });

    it('overwrite resolves true when the save succeeds and false when it fails', async () => {
      const { result } = await startEditing();
      vi.mocked(apiClient.serverConfig.saveServerDzConfig).mockResolvedValueOnce(saveResponse);
      let done: boolean | undefined;
      await act(async () => {
        done = await result.current.overwrite();
      });
      expect(done).toBe(true);

      vi.mocked(apiClient.serverConfig.saveServerDzConfig).mockRejectedValueOnce(
        new Error('Disk full'),
      );
      await act(async () => {
        done = await result.current.overwrite();
      });
      expect(done).toBe(false);
    });

    it('restore resolves true when the revision is written and false when it fails', async () => {
      const { result } = await startEditing();
      vi.mocked(apiClient.serverConfig.restoreConfigRevision).mockResolvedValueOnce(saveResponse);
      let done: boolean | undefined;
      await act(async () => {
        done = await result.current.restore(REVISION_ID);
      });
      expect(done).toBe(true);

      await waitFor(() => expect(result.current.session.status).toBe('editing'));
      vi.mocked(apiClient.serverConfig.restoreConfigRevision).mockRejectedValueOnce(
        new Error('Disk full'),
      );
      await act(async () => {
        done = await result.current.restore(REVISION_ID);
      });
      expect(done).toBe(false);
    });
  });
});
