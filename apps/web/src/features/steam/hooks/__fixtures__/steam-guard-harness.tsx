import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from '@testing-library/react';

import type { SteamChallengeEventDto } from '@aegis/api-contracts';

import {
  type RealtimeEventListener,
  RealtimeEventsContext,
} from '../../../../core/realtime/realtime-events.context';
import { SteamGuardProvider } from '../SteamGuardProvider';

export const CH_1 = '11111111-1111-4111-8111-111111111111';
export const CH_2 = '22222222-2222-4222-8222-222222222222';

/** Stand-in for the shell's realtime stream: tests push events by name. */
export function createBus() {
  const listeners = new Map<string, Set<RealtimeEventListener>>();
  return {
    subscribe: (event: string, listener: RealtimeEventListener) => {
      const set = listeners.get(event) ?? new Set<RealtimeEventListener>();
      set.add(listener);
      listeners.set(event, set);
      return () => {
        set.delete(listener);
      };
    },
    emit(event: string, data: unknown) {
      act(() => {
        listeners.get(event)?.forEach(listener => listener(data));
      });
    },
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
}
export type Bus = ReturnType<typeof createBus>;

export const challenge = (over: Partial<SteamChallengeEventDto> = {}): SteamChallengeEventDto => ({
  challengeId: CH_1,
  type: 'OTP_CODE',
  timeoutSeconds: 90,
  createdAt: '2026-12-09T10:00:00.000Z',
  ...over,
});

export const newQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

export function guardWrapper(bus: Bus, client: QueryClient = newQueryClient()) {
  function GuardWrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <RealtimeEventsContext.Provider value={bus.subscribe}>
          <SteamGuardProvider>{children}</SteamGuardProvider>
        </RealtimeEventsContext.Provider>
      </QueryClientProvider>
    );
  }
  return GuardWrapper;
}
