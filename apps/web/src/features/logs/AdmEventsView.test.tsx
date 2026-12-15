import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@aegis/api-client';
import type { ServerAdmEventDto } from '@aegis/api-contracts';

import { AdmEventsView } from './AdmEventsView';

const navigateMock = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
}));

const SERVER_ID = '55555555-5555-4555-a555-555555555555';
const FILE = { name: 'DayZServer_x64.ADM', size: 512, modifiedAt: '2026-11-17T12:00:00.000Z' };

const event = (overrides: Partial<ServerAdmEventDto>): ServerAdmEventDto => ({
  lineNumber: 1,
  timestamp: '19:00:00',
  type: 'connect',
  player: { name: 'Alice', uid: 'uidA=', coords: null },
  otherPlayer: null,
  subject: null,
  weapon: null,
  damage: null,
  zone: null,
  distance: null,
  message: null,
  raw: 'raw',
  ...overrides,
});

let getEvents: ReturnType<typeof vi.spyOn>;

function renderView(file: string | undefined) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AdmEventsView serverId={SERVER_ID} file={file} />
    </QueryClientProvider>,
  );
}

const lastParams = () => getEvents.mock.calls.at(-1)?.[1] as Record<string, unknown>;

describe('AdmEventsView (AC-3)', () => {
  beforeEach(() => {
    navigateMock.mockReset();
    getEvents = vi.spyOn(apiClient.servers, 'getAdmEvents').mockResolvedValue({
      file: FILE,
      events: [],
      truncated: false,
      scannedBytes: 512,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('asks for combat, session, building and chat events by default and not for positions', async () => {
    renderView(FILE.name);

    await waitFor(() => expect(getEvents).toHaveBeenCalled());

    expect(lastParams()).toEqual({
      file: FILE.name,
      types: 'kill,hit,suicide,died,connect,disconnect,build,dismantle,place,chat',
      player: undefined,
    });
    expect(screen.getByRole('button', { name: 'Positions' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('adds and removes a group from the request when its button is toggled', async () => {
    renderView(FILE.name);
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Positions' }));
    await waitFor(() => expect(lastParams().types).toMatch(/chat,position$/));

    fireEvent.click(screen.getByRole('button', { name: 'Combat' }));
    await waitFor(() =>
      expect(lastParams().types).toBe('connect,disconnect,build,dismantle,place,chat,position'),
    );
  });

  it('sends no request once the last group is switched off', async () => {
    renderView(FILE.name);
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    for (const name of ['Combat', 'Sessions', 'Building & raids']) {
      fireEvent.click(screen.getByRole('button', { name }));
    }
    await waitFor(() => expect(lastParams().types).toBe('chat'));
    const before = getEvents.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    await Promise.resolve();

    expect(getEvents).toHaveBeenCalledTimes(before);
    expect(await screen.findByText('No ADM events match the current filters.')).toBeInTheDocument();
  });

  it('filters by player and clears the filter again', async () => {
    renderView(FILE.name);
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByLabelText('Filter by player name or UID…'), {
      target: { value: '  alice ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    await waitFor(() => expect(lastParams().player).toBe('alice'));

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(lastParams().player).toBeUndefined());
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Filter by player name or UID…')).toHaveValue('');
  });

  it('does not load events while no file is known', () => {
    renderView(undefined);

    expect(getEvents).not.toHaveBeenCalled();
    expect(screen.getByText('No ADM events match the current filters.')).toBeInTheDocument();
  });

  it('shows an error notice when the events cannot be read', async () => {
    getEvents.mockRejectedValue(new Error('boom'));

    renderView(FILE.name);

    expect(await screen.findByText('Could not parse ADM events')).toBeInTheDocument();
  });

  it('reports a truncated result with the number of events shown', async () => {
    getEvents.mockResolvedValue({
      file: FILE,
      events: [event({ lineNumber: 1 }), event({ lineNumber: 2 })],
      truncated: true,
      scannedBytes: 2048,
    });

    renderView(FILE.name);

    expect(await screen.findByText('Showing latest 2 events')).toBeInTheDocument();
    expect(screen.getByText('2 events')).toBeInTheDocument();
  });

  it('describes each event kind in the details column', async () => {
    getEvents.mockResolvedValue({
      file: FILE,
      events: [
        event({
          lineNumber: 1,
          type: 'hit',
          otherPlayer: { name: 'Bob', uid: 'b', coords: null },
          weapon: 'AKM',
          zone: 'Head',
          damage: 12,
          distance: 30,
        }),
        event({ lineNumber: 2, type: 'kill', subject: 'Infected' }),
        event({ lineNumber: 3, type: 'chat', message: 'hello' }),
        event({
          lineNumber: 4,
          type: 'position',
          player: { name: 'Carol', uid: 'c', coords: { x: 1, y: 2, z: 3 } },
        }),
        event({ lineNumber: 5, type: 'disconnect', timestamp: null }),
      ],
      truncated: false,
      scannedBytes: 1,
    });

    renderView(FILE.name);

    expect(await screen.findByText('Bob · AKM · Head · 12 dmg · 30 m')).toBeInTheDocument();
    expect(screen.getByText('Infected')).toBeInTheDocument();
    expect(screen.getByText('hello')).toBeInTheDocument();
    expect(screen.getByText('<1, 2, 3>')).toBeInTheDocument();
    // An event without details and a timestamp shows a dash in both columns.
    expect(screen.getAllByText('—')).toHaveLength(2);
  });
});
