import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import { DEFAULT_LAUNCH_OPTIONS, type ServerWarningDto } from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';
import { serverQueryKeys, UnsavedChangesScope } from '@aegis/web/core';
import {
  restoreEnglish,
  switchToUkrainianTestBundle,
} from '@aegis/web/core/i18n/__fixtures__/uk-test-bundle';
import { createQueryErrorHandler } from '@aegis/web/core/query/query-error-handler';

import { CreateServerModal } from './CreateServerModal';

const mockSetActiveServerId = vi.fn();

vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  return {
    ...actual,
    useActiveServer: () => ({
      servers: [],
      activeServer: null,
      activeServerId: null,
      setActiveServerId: mockSetActiveServerId,
      isLoading: false,
      error: null,
    }),
  };
});

vi.mock('@aegis/api-client', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/api-client')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      servers: {
        ...actual.apiClient.servers,
        create: vi.fn(),
        readDiskQueryPort: vi.fn(),
      },
    },
  };
});

const UK_SERVER_VALIDATION = {
  serverSettings: {
    validation: {
      portRange: 'UK порт від {{min}} до {{max}}',
      serverName: {
        tooLong: 'UK назва до {{max}} символів',
        controlCharacters: 'UK назва без керівних символів',
      },
      rconPassword: {
        length: 'UK пароль RCON від {{min}} до {{max}} символів',
        characters: 'UK пароль RCON: недопустимі символи',
      },
    },
  },
};

// jsdom does not turn the Escape key into the native `cancel` event, so fire it on the dialog.
const pressEscape = (dialog: HTMLElement = screen.getByRole('dialog')) =>
  fireEvent(dialog, new Event('cancel', { cancelable: true }));

describe('CreateServerModal', () => {
  let queryClient: QueryClient;
  const mockOnClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.servers.readDiskQueryPort).mockResolvedValue({ queryPort: null });
    vi.spyOn(showToast, 'success').mockReturnValue('toast-success-id');
    vi.spyOn(showToast, 'error').mockReturnValue('toast-error-id');
    vi.spyOn(showToast, 'warning').mockReturnValue('toast-warning-id');
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
  });

  const renderModal = (isOpen = true) =>
    render(
      <QueryClientProvider client={queryClient}>
        <CreateServerModal isOpen={isOpen} onClose={mockOnClose} />
      </QueryClientProvider>,
    );

  it('renders nothing when isOpen is false', () => {
    const { container } = renderModal(false);
    expect(container).toBeEmptyDOMElement();
  });

  const serverDetailDefaults = {
    maxPlayers: 60,
    rconIp: '127.0.0.1',
    publicAddress: null,
    playerMessageLanguage: 'en-US' as const,
    playerWarningMinutes: [30, 20, 15, 10, 5, 4, 3, 2],
    rconPassword: 'secretpass' as string | null,
    warnings: [] as ServerWarningDto[],
  };

  it('renders modal elements and handles form input modification and submission', async () => {
    vi.mocked(apiClient.servers.create).mockResolvedValue({
      id: 'srv-123',
      name: 'Namalsk Hardcore',
      description: 'Survival server',
      status: 'stopped',
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      installPath: 'C:\\DayZ',
      profilePath: 'profiles',
      missionPath: 'mpmissions\\dayzOffline.chernarusplus',
      launchOptions: DEFAULT_LAUNCH_OPTIONS,
      runtime: null,
      pendingStop: null,
      restartRequested: false,
      hostTimeZone: 'UTC',
      autoRestart: false,
      startWithAegis: false,
      lastExit: null,
      isDefault: true,
      ...serverDetailDefaults,
      maxPlayers: 80,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    renderModal(true);

    expect(screen.getByRole('heading', { name: 'Create DayZ Server' })).toBeInTheDocument();
    expect(screen.getByLabelText('Steam query port (optional)')).toHaveValue(null);
    expect(screen.queryByLabelText(/Max Players/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Profile Path/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Mission Path/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Launch Parameters/i)).not.toBeInTheDocument();

    // Type into inputs
    fireEvent.change(screen.getByLabelText(/Server Name/i), {
      target: { value: 'Namalsk Hardcore' },
    });
    fireEvent.change(screen.getByLabelText(/Description/i), {
      target: { value: 'Survival server' },
    });
    fireEvent.change(screen.getByLabelText(/^Game Port$/i), {
      target: { value: '2302' },
    });
    fireEvent.change(screen.getByLabelText(/RCON Port/i), {
      target: { value: '2310' },
    });
    fireEvent.change(screen.getByLabelText(/RCON Password/i), {
      target: { value: 'secretpass' },
    });
    fireEvent.change(screen.getByLabelText(/Installation Path/i), {
      target: { value: 'C:\\DayZ' },
    });

    // Toggle isDefault
    const defaultToggle = screen.getByLabelText(/Default Instance/i);
    fireEvent.click(defaultToggle);

    // Submit form
    fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));

    await waitFor(() => {
      expect(apiClient.servers.create).toHaveBeenCalledWith({
        name: 'Namalsk Hardcore',
        description: 'Survival server',
        gamePort: 2302,
        rconPort: 2310,
        rconPassword: 'secretpass',
        installPath: 'C:\\DayZ',
        isDefault: true,
      });
      expect(showToast.success).toHaveBeenCalledWith(
        'Server Created',
        'Server "Namalsk Hardcore" has been created successfully.',
        undefined,
      );
      expect(mockSetActiveServerId).toHaveBeenCalledWith('srv-123');
      expect(mockOnClose).toHaveBeenCalled();
    });
  });

  describe('install path warnings (AC-5)', () => {
    const createdServer = (warnings: ServerWarningDto[]) => ({
      id: 'srv-warn',
      name: 'Namalsk',
      description: null,
      status: 'stopped' as const,
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      installPath: '/srv/definitely/not/here',
      profilePath: 'profiles',
      missionPath: 'mpmissions/dayzOffline.chernarusplus',
      launchOptions: DEFAULT_LAUNCH_OPTIONS,
      runtime: null,
      pendingStop: null,
      restartRequested: false,
      hostTimeZone: 'UTC',
      autoRestart: false,
      startWithAegis: false,
      lastExit: null,
      isDefault: false,
      ...serverDetailDefaults,
      warnings,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const submit = async () => {
      renderModal(true);
      fireEvent.change(screen.getByLabelText(/Server Name/i), { target: { value: 'Namalsk' } });
      fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));
      await waitFor(() => expect(mockOnClose).toHaveBeenCalledTimes(1));
    };

    it('shows the green toast and one amber toast for INSTALL_PATH_MISSING', async () => {
      vi.mocked(apiClient.servers.create).mockResolvedValue(
        createdServer([{ code: 'INSTALL_PATH_MISSING', message: 'missing' }]),
      );

      await submit();

      expect(showToast.success).toHaveBeenCalledTimes(1);
      expect(showToast.success).toHaveBeenCalledWith(
        'Server Created',
        expect.stringContaining('Namalsk'),
        undefined,
      );
      expect(showToast.warning).toHaveBeenCalledTimes(1);
      expect(showToast.warning).toHaveBeenCalledWith(
        'Install folder not found',
        'The folder "/srv/definitely/not/here" does not exist yet. The server is saved; prepare it later.',
        undefined,
      );
      expect(showToast.error).not.toHaveBeenCalled();
    });

    it('shows one amber toast for SERVER_EXECUTABLE_MISSING', async () => {
      vi.mocked(apiClient.servers.create).mockResolvedValue(
        createdServer([{ code: 'SERVER_EXECUTABLE_MISSING', message: 'no exe' }]),
      );

      await submit();

      expect(showToast.warning).toHaveBeenCalledTimes(1);
      expect(showToast.warning).toHaveBeenCalledWith(
        'Server files not found',
        '"/srv/definitely/not/here" has no DayZ server executable yet. The server is saved; install the server files later.',
        undefined,
      );
    });

    it('names only the first warning when several come back', async () => {
      vi.mocked(apiClient.servers.create).mockResolvedValue(
        createdServer([
          { code: 'INSTALL_PATH_MISSING', message: 'missing' },
          { code: 'SERVER_EXECUTABLE_MISSING', message: 'no exe' },
        ]),
      );

      await submit();

      expect(showToast.warning).toHaveBeenCalledTimes(1);
      expect(showToast.warning).toHaveBeenCalledWith(
        'Install folder not found',
        expect.any(String),
        undefined,
      );
    });

    it('shows only the green toast when there are no warnings', async () => {
      vi.mocked(apiClient.servers.create).mockResolvedValue(createdServer([]));

      await submit();

      expect(showToast.success).toHaveBeenCalledTimes(1);
      expect(showToast.warning).not.toHaveBeenCalled();
    });
  });

  it('validates port range bounds, distinct game/RCON ports, short passwords, and required install path', async () => {
    renderModal(true);

    fireEvent.change(screen.getByLabelText(/Server Name/i), {
      target: { value: 'Test' },
    });
    fireEvent.change(screen.getByLabelText(/Installation Path/i), {
      target: { value: '   ' },
    });
    fireEvent.change(screen.getByLabelText(/^Game Port$/i), {
      target: { value: '500' },
    });
    fireEvent.change(screen.getByLabelText(/RCON Port/i), {
      target: { value: '70000' },
    });
    fireEvent.change(screen.getByLabelText(/RCON Password/i), {
      target: { value: '123' },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));

    expect(screen.getByText('Installation path is required.')).toBeInTheDocument();
    expect(screen.getAllByText('Port must be between 1024 and 65535.')).toHaveLength(2);
    expect(
      screen.getByText('RCON password must be between 6 and 32 characters'),
    ).toBeInTheDocument();
    expect(showToast.error).not.toHaveBeenCalled();

    // Reject control characters in Server Name via serverNameSchema
    fireEvent.change(screen.getByLabelText(/Server Name/i), {
      target: { value: 'Bad\0Name' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));
    expect(
      screen.getByText('Control characters (CR, LF, null bytes) are forbidden'),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Server Name/i), {
      target: { value: 'Test' },
    });

    // Type into gamePort to clear its error
    fireEvent.change(screen.getByLabelText(/^Game Port$/i), {
      target: { value: '2302' },
    });
    expect(screen.getAllByText('Port must be between 1024 and 65535.')).toHaveLength(1);

    // Set matching game and rcon ports to trigger distinct validation
    fireEvent.change(screen.getByLabelText(/RCON Port/i), {
      target: { value: '2302' },
    });
    fireEvent.change(screen.getByLabelText(/Installation Path/i), {
      target: { value: 'C:\\DayZ' },
    });
    fireEvent.change(screen.getByLabelText(/RCON Password/i), {
      target: { value: 'validpass' },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));

    expect(screen.getByText('Game port and RCON port must be distinct.')).toBeInTheDocument();
  });

  it('highlights all conflicting/invalid fields inline with no error toast, and toasts a non-field API failure (REQ-03)', async () => {
    // 1. Simultaneous 409 conflicts on name, gamePort, and rconPort
    vi.mocked(apiClient.servers.create).mockRejectedValueOnce(
      new ApiError('Server conflicts', 409, {
        statusCode: 409,
        error: 'Conflict',
        errorCode: 'SERVER_NAME_CONFLICT',
        message: "Server with name 'Duplicate Server' already exists",
        params: { name: 'Duplicate Server' },
        fieldErrors: {
          name: {
            code: 'SERVER_NAME_CONFLICT',
            message: "Server with name 'Duplicate Server' already exists",
            params: { name: 'Duplicate Server' },
          },
          gamePort: {
            code: 'SERVER_PORT_COLLISION',
            message: 'Port 2302 collides',
            params: { port: 2302, occupiedBy: 'DayZ Local', occupiedById: 'srv-1' },
          },
          rconPort: {
            code: 'SERVER_PORT_COLLISION',
            message: 'Port 2310 collides',
            params: { port: 2310, occupiedBy: 'DayZ Local', occupiedById: 'srv-1' },
          },
        },
      }),
    );

    renderModal(true);

    fireEvent.change(screen.getByLabelText(/Server Name/i), {
      target: { value: 'Duplicate Server' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));

    await waitFor(() => {
      expect(
        screen.getByText('A server named "Duplicate Server" already exists.'),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Port 2302 is already in use by server "DayZ Local".'),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Port 2310 is already in use by server "DayZ Local".'),
      ).toBeInTheDocument();
    });
    expect(showToast.error).not.toHaveBeenCalled();

    // 2. 400 VALIDATION_FAILED with structured fieldErrors -> inline only
    vi.mocked(apiClient.servers.create).mockRejectedValueOnce(
      new ApiError('Validation failed', 400, {
        statusCode: 400,
        error: 'Bad Request',
        errorCode: 'VALIDATION_FAILED',
        message: 'Path traversal (..) is not permitted',
        fieldErrors: {
          installPath: {
            code: 'PATH_TRAVERSAL_FORBIDDEN',
            message: 'Path traversal (..) is not permitted',
          },
        },
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));

    await waitFor(() => {
      expect(screen.getByText('Path traversal (..) is not permitted.')).toBeInTheDocument();
    });
    expect(showToast.error).not.toHaveBeenCalled();

    // 3. Non-field 500 server error -> toast only
    vi.mocked(apiClient.servers.create).mockRejectedValueOnce(
      new ApiError('Internal error', 500, {
        statusCode: 500,
        error: 'Internal Server Error',
        errorCode: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal server error occurred.',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));

    await waitFor(() => {
      expect(showToast.error).toHaveBeenCalledWith(
        'Internal Server Error',
        'An unexpected error occurred on the server. Please try again.',
        undefined,
      );
    });
  });

  describe('Steam query port (DSM-00402)', () => {
    const portField = () => screen.getByLabelText('Steam query port (optional)');
    const pathField = () => screen.getByLabelText(/Installation Path/i);
    const create = () => fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));
    const type = (field: HTMLElement, value: string) =>
      fireEvent.change(field, { target: { value } });
    const enterPath = (value: string) => {
      type(pathField(), value);
      fireEvent.blur(pathField());
    };
    const diskPorts = (ports: Record<string, number | null>) =>
      vi
        .mocked(apiClient.servers.readDiskQueryPort)
        .mockImplementation(({ installPath }) =>
          Promise.resolve({ queryPort: ports[installPath] ?? null }),
        );
    const pendingCreate = () =>
      vi.mocked(apiClient.servers.create).mockReturnValue(new Promise(() => undefined));
    const sentQueryPort = async () => {
      await waitFor(() => expect(apiClient.servers.create).toHaveBeenCalled());
      return vi.mocked(apiClient.servers.create).mock.calls[0][0].queryPort;
    };
    const conflict = (code: string, params: Record<string, string | number>) =>
      new ApiError('Conflict', 409, {
        statusCode: 409,
        error: 'Conflict',
        errorCode: 'SERVER_PORT_COLLISION',
        message: 'collision',
        fieldErrors: { queryPort: { code, message: 'collision', params } },
      });

    it('is optional, has a hint and sends no queryPort when left empty', async () => {
      pendingCreate();
      renderModal();
      type(screen.getByLabelText(/Server Name/i), 'Test');

      expect(portField()).toHaveAccessibleDescription(
        'Saved to serverDZ.cfg. Leave empty to use the value from serverDZ.cfg, or a free port.',
      );
      create();

      expect(await sentQueryPort()).toBeUndefined();
    });

    it('sends a typed port as a number', async () => {
      pendingCreate();
      renderModal();
      type(screen.getByLabelText(/Server Name/i), 'Test');
      type(portField(), '27099');

      create();

      expect(await sentQueryPort()).toBe(27099);
    });

    it.each([
      ['1023', 'Port must be between 1024 and 65535.'],
      ['65536', 'Port must be between 1024 and 65535.'],
      ['0', 'Port must be between 1024 and 65535.'],
      ['2302', 'Query port must differ from the game port and the RCON port.'],
      ['2310', 'Query port must differ from the game port and the RCON port.'],
    ])('shows an error at the field for %s and does not submit', (value, message) => {
      renderModal();
      type(screen.getByLabelText(/Server Name/i), 'Test');
      type(screen.getByLabelText(/^Game Port$/i), '2302');
      type(screen.getByLabelText(/RCON Port/i), '2310');
      type(portField(), value);

      create();

      expect(portField()).toHaveAccessibleDescription(expect.stringContaining(message));
      expect(portField()).toHaveAttribute('aria-invalid', 'true');
      expect(apiClient.servers.create).not.toHaveBeenCalled();
    });

    it.each([
      [
        'SERVER_PORT_COLLISION',
        { port: 27016, occupiedBy: 'DayZ Local' },
        'Port 27016 is already in use by server "DayZ Local".',
      ],
      [
        'QUERY_PORT_CFG_COLLISION',
        { port: 27016, occupiedBy: 'DayZ Local' },
        'serverDZ.cfg sets steamQueryPort 27016, which server "DayZ Local" already uses. Enter another port.',
      ],
      [
        'QUERY_PORT_CFG_NOT_DISTINCT',
        { port: 2302 },
        "serverDZ.cfg sets steamQueryPort 2302, which is this server's game or RCON port. Enter another port.",
      ],
      [
        'QUERY_PORT_CFG_IN_USE',
        { name: 'DayZ Local', status: 'running' },
        'Server "DayZ Local" is running from this folder and shares its serverDZ.cfg. Stop it, or leave this field empty.',
      ],
    ])('shows %s at the field with no error toast', async (code, params, message) => {
      vi.mocked(apiClient.servers.create).mockRejectedValueOnce(conflict(code, params));
      renderModal();
      type(screen.getByLabelText(/Server Name/i), 'Second');

      create();

      await waitFor(() => expect(screen.getByText(message)).toBeInTheDocument());
      expect(showToast.error).not.toHaveBeenCalled();
      expect(mockOnClose).not.toHaveBeenCalled();
    });

    it('fills the field from the folder only after the path is left, without sending it', async () => {
      pendingCreate();
      diskPorts({ 'D:\\Two': 27022 });
      renderModal();
      type(screen.getByLabelText(/Server Name/i), 'Test');
      await waitFor(() => expect(apiClient.servers.readDiskQueryPort).toHaveBeenCalledTimes(1));

      type(pathField(), 'D:\\T');
      type(pathField(), 'D:\\Two');
      expect(apiClient.servers.readDiskQueryPort).toHaveBeenCalledTimes(1);

      fireEvent.blur(pathField());
      await waitFor(() => expect(portField()).toHaveValue(27022));
      expect(apiClient.servers.readDiskQueryPort).toHaveBeenLastCalledWith({
        installPath: 'D:\\Two',
      });

      create();
      expect(await sentQueryPort()).toBeUndefined();
    });

    it('updates an auto-filled value for another folder and clears it when there is none', async () => {
      diskPorts({ 'D:\\One': 27021, 'D:\\Two': 27022 });
      renderModal();

      enterPath('D:\\One');
      await waitFor(() => expect(portField()).toHaveValue(27021));
      enterPath('D:\\Two');
      await waitFor(() => expect(portField()).toHaveValue(27022));
      enterPath('D:\\None');
      await waitFor(() => expect(portField()).toHaveValue(null));
    });

    it('drops the auto-filled value while the path is being changed', async () => {
      diskPorts({ 'D:\\One': 27021 });
      renderModal();
      enterPath('D:\\One');
      await waitFor(() => expect(portField()).toHaveValue(27021));

      type(pathField(), 'D:\\Oth');

      expect(portField()).toHaveValue(null);
    });

    it('never overwrites a typed value', async () => {
      diskPorts({ 'D:\\One': 27021 });
      renderModal();
      type(portField(), '27099');

      enterPath('D:\\One');

      await waitFor(() =>
        expect(apiClient.servers.readDiskQueryPort).toHaveBeenCalledWith({
          installPath: 'D:\\One',
        }),
      );
      await act(async () => {});
      expect(portField()).toHaveValue(27099);
    });

    it('refills an emptied field for another folder', async () => {
      diskPorts({ 'D:\\One': 27021 });
      renderModal();
      type(portField(), '27099');
      type(portField(), '');

      enterPath('D:\\One');

      await waitFor(() => expect(portField()).toHaveValue(27021));
    });

    it('clears a server error on the field when the folder changes', async () => {
      vi.mocked(apiClient.servers.create).mockRejectedValueOnce(
        conflict('QUERY_PORT_CFG_NOT_DISTINCT', { port: 2302 }),
      );
      renderModal();
      type(screen.getByLabelText(/Server Name/i), 'Test');
      create();
      await waitFor(() => expect(portField()).toHaveAttribute('aria-invalid', 'true'));

      type(pathField(), 'D:\\Other');

      expect(screen.queryByText(/serverDZ\.cfg sets steamQueryPort/)).not.toBeInTheDocument();
    });

    it('does not look up a blank path', async () => {
      renderModal();
      await waitFor(() => expect(apiClient.servers.readDiskQueryPort).toHaveBeenCalledTimes(1));

      enterPath('   ');
      await act(async () => {});

      expect(apiClient.servers.readDiskQueryPort).toHaveBeenCalledTimes(1);
      expect(portField()).toHaveValue(null);
    });

    it('stays empty with no toast when the lookup is refused', async () => {
      const notify = vi.fn();
      queryClient = new QueryClient({
        queryCache: new QueryCache({ onError: createQueryErrorHandler({ notify }).onQueryError }),
      });
      vi.mocked(apiClient.servers.readDiskQueryPort).mockRejectedValue(
        new ApiError('Bad path', 400, {
          statusCode: 400,
          error: 'Bad Request',
          errorCode: 'VALIDATION_FAILED',
          message: 'Bad path',
        }),
      );
      renderModal();

      enterPath('relative');

      await waitFor(() =>
        expect(
          queryClient.getQueryCache().find({
            queryKey: ['servers', 'disk-query-port', 'relative'],
          })?.state.status,
        ).toBe('error'),
      );
      expect(portField()).toHaveValue(null);
      expect(notify).not.toHaveBeenCalled();
      expect(showToast.error).not.toHaveBeenCalled();
    });
  });

  it('keeps Create Server enabled, focuses the first invalid field on submit, and re-validates live (DSM-00137)', () => {
    renderModal(true);
    const submit = screen.getByRole('button', { name: /^Create Server$/i });
    expect(submit).toBeEnabled();
    expect(submit).not.toHaveAttribute('aria-disabled');

    const nameInput = screen.getByLabelText(/Server Name/i);
    fireEvent.change(nameInput, { target: { value: '' } });
    expect(screen.queryByText('Server name is required.')).not.toBeInTheDocument();

    fireEvent.click(submit);
    expect(screen.getByText('Server name is required.')).toBeInTheDocument();
    expect(nameInput).toHaveFocus();
    expect(apiClient.servers.create).not.toHaveBeenCalled();

    fireEvent.change(nameInput, { target: { value: 'New Server' } });
    expect(screen.queryByText('Server name is required.')).not.toBeInTheDocument();
  });

  it('closes modal when Cancel button or X icon is clicked', () => {
    renderModal(true);

    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    fireEvent.click(cancelBtn);
    expect(mockOnClose).toHaveBeenCalledTimes(1);

    const closeBtn = screen.getByRole('button', { name: /Close dialog/i });
    fireEvent.click(closeBtn);
    expect(mockOnClose).toHaveBeenCalledTimes(2);
  });

  it('closes modal on Escape key or backdrop click when not submitting (QA-02)', () => {
    renderModal(true);

    pressEscape();
    expect(mockOnClose).toHaveBeenCalledTimes(1);

    const dialog = screen.getByRole('dialog', { name: /Create DayZ Server/i });
    fireEvent.click(dialog);
    expect(mockOnClose).toHaveBeenCalledTimes(2);
  });

  it('resets dirty form values and validation errors when closed and re-opened (QA-05)', () => {
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <CreateServerModal isOpen={true} onClose={mockOnClose} />
      </QueryClientProvider>,
    );

    const nameInput = screen.getByLabelText(/Server Name/i);
    fireEvent.change(nameInput, { target: { value: 'Dirty Server Name' } });
    fireEvent.change(screen.getByLabelText(/Installation Path/i), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));

    expect(screen.getByText('Installation path is required.')).toBeInTheDocument();
    expect(nameInput).toHaveValue('Dirty Server Name');

    // Close modal
    rerender(
      <QueryClientProvider client={queryClient}>
        <CreateServerModal isOpen={false} onClose={mockOnClose} />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Re-open modal
    rerender(
      <QueryClientProvider client={queryClient}>
        <CreateServerModal isOpen={true} onClose={mockOnClose} />
      </QueryClientProvider>,
    );

    expect(screen.getByLabelText(/Server Name/i)).toHaveValue('');
    expect(screen.getByLabelText(/Installation Path/i)).toHaveValue('C:\\DayZServer');
    expect(screen.queryByText('Installation path is required.')).not.toBeInTheDocument();
  });

  it('ignores rapid duplicate submit clicks while create mutation is in flight (QA-01)', async () => {
    let resolveCreate!: (val: Awaited<ReturnType<typeof apiClient.servers.create>>) => void;
    vi.mocked(apiClient.servers.create).mockReturnValueOnce(
      new Promise(resolve => {
        resolveCreate = resolve;
      }),
    );

    renderModal(true);

    fireEvent.change(screen.getByLabelText(/Server Name/i), {
      target: { value: 'Single Flight Server' },
    });

    const submitBtn = screen.getByRole('button', { name: /^Create Server$/i });
    const form = submitBtn.closest('form')!;

    // Rapid synchronous double-submit
    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => {
      expect(apiClient.servers.create).toHaveBeenCalledTimes(1);
    });

    resolveCreate({
      id: 'srv-999',
      name: 'Single Flight Server',
      description: null,
      status: 'stopped',
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      installPath: 'C:\\DayZServer',
      profilePath: 'profiles',
      missionPath: 'mpmissions\\dayzOffline.chernarusplus',
      launchOptions: DEFAULT_LAUNCH_OPTIONS,
      runtime: null,
      pendingStop: null,
      restartRequested: false,
      hostTimeZone: 'UTC',
      autoRestart: false,
      startWithAegis: false,
      lastExit: null,
      isDefault: false,
      ...serverDetailDefaults,
      rconPassword: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await waitFor(() => {
      expect(mockOnClose).toHaveBeenCalled();
    });
  });

  it('submits undefined rconPassword when password field is left blank', async () => {
    vi.mocked(apiClient.servers.create).mockResolvedValue({
      id: 'srv-minimal',
      name: 'Minimal Server',
      description: null,
      status: 'stopped',
      gamePort: 2302,
      queryPort: 27016,
      rconPort: 2310,
      installPath: 'C:\\DayZServer',
      profilePath: 'profiles',
      missionPath: 'mpmissions\\dayzOffline.chernarusplus',
      launchOptions: DEFAULT_LAUNCH_OPTIONS,
      runtime: null,
      pendingStop: null,
      restartRequested: false,
      hostTimeZone: 'UTC',
      autoRestart: false,
      startWithAegis: false,
      lastExit: null,
      isDefault: false,
      ...serverDetailDefaults,
      rconPassword: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    renderModal(true);

    fireEvent.change(screen.getByLabelText(/Server Name/i), {
      target: { value: 'Minimal Server' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));

    await waitFor(() => {
      expect(apiClient.servers.create).toHaveBeenCalledWith({
        name: 'Minimal Server',
        description: undefined,
        gamePort: 2302,
        rconPort: 2310,
        rconPassword: undefined,
        installPath: 'C:\\DayZServer',
        isDefault: false,
      });
    });
  });

  describe('unsaved changes guard (DSM-00138)', () => {
    const renderGuarded = () =>
      render(
        <QueryClientProvider client={queryClient}>
          <UnsavedChangesScope>
            <CreateServerModal isOpen onClose={mockOnClose} />
          </UnsavedChangesScope>
        </QueryClientProvider>,
      );
    const discardDialog = () =>
      screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' });

    it('closes without asking while the form still holds its defaults', () => {
      renderGuarded();

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(mockOnClose).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    it('asks before discarding typed input and closes only after "Discard changes"', async () => {
      renderGuarded();
      fireEvent.change(screen.getByLabelText(/Server Name/i), { target: { value: 'Namalsk' } });

      pressEscape();
      fireEvent.click(within(discardDialog()).getByRole('button', { name: 'Keep editing' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(mockOnClose).not.toHaveBeenCalled();
      expect(screen.getByLabelText(/Server Name/i)).toHaveValue('Namalsk');

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(within(discardDialog()).getByRole('button', { name: 'Discard changes' }));
      await waitFor(() => expect(mockOnClose).toHaveBeenCalledTimes(1));
    });

    it('switches to the created server and closes without asking', async () => {
      vi.mocked(apiClient.servers.create).mockResolvedValue({
        id: 'srv-new',
        name: 'Namalsk',
        description: null,
        status: 'stopped',
        gamePort: 2302,
        queryPort: 27016,
        rconPort: 2310,
        installPath: 'C:\\DayZServer',
        profilePath: 'profiles',
        missionPath: 'mpmissions\\dayzOffline.chernarusplus',
        launchOptions: DEFAULT_LAUNCH_OPTIONS,
        runtime: null,
        pendingStop: null,
        restartRequested: false,
        hostTimeZone: 'UTC',
        autoRestart: false,
        startWithAegis: false,
        lastExit: null,
        isDefault: false,
        ...serverDetailDefaults,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      renderGuarded();
      fireEvent.change(screen.getByLabelText(/Server Name/i), { target: { value: 'Namalsk' } });

      fireEvent.click(screen.getByRole('button', { name: 'Create Server' }));

      await waitFor(() => expect(mockOnClose).toHaveBeenCalledTimes(1));
      expect(mockSetActiveServerId).toHaveBeenCalledWith('srv-new');
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      // The list cache knows the new server before the switch, so URL sync keeps it selected.
      expect(
        queryClient.getQueryData<{ id: string }[]>(serverQueryKeys.list())?.map(s => s.id),
      ).toContain('srv-new');
    });
  });

  // R-STR-4: the contract messages shown inline come from the dictionary. Assumed keys:
  // serverSettings.validation.portRange ({{min}}, {{max}}),
  // serverSettings.validation.serverName.{tooLong ({{max}}), controlCharacters},
  // serverSettings.validation.rconPassword.{length ({{min}}, {{max}}), characters}.
  describe('inline contract messages in the current language (R-STR-4)', () => {
    afterEach(async () => {
      cleanup();
      await act(async () => {
        await restoreEnglish();
      });
    });

    const inUkrainian = () =>
      act(async () => {
        await switchToUkrainianTestBundle(UK_SERVER_VALIDATION);
      });

    const fillValidForm = () => {
      fireEvent.change(screen.getByLabelText(/Server Name/i), { target: { value: 'Test' } });
      fireEvent.change(screen.getByLabelText(/Installation Path/i), {
        target: { value: 'C:\\DayZ' },
      });
    };

    const create = () => fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));

    it('shows the port range message from the dictionary for out-of-range ports', async () => {
      await inUkrainian();
      renderModal(true);
      fillValidForm();
      fireEvent.change(screen.getByLabelText(/^Game Port$/i), { target: { value: '500' } });
      fireEvent.change(screen.getByLabelText(/RCON Port/i), { target: { value: '70000' } });

      create();

      expect(screen.getAllByText('UK порт від 1024 до 65535')).toHaveLength(2);
      expect(screen.queryByText('Port must be between 1024 and 65535.')).not.toBeInTheDocument();
    });

    it('shows the server name message from the dictionary for control characters', async () => {
      await inUkrainian();
      renderModal(true);
      fillValidForm();
      fireEvent.change(screen.getByLabelText(/Server Name/i), { target: { value: 'Bad\0Name' } });

      create();

      expect(screen.getByText('UK назва без керівних символів')).toBeInTheDocument();
    });

    it('shows the server name message from the dictionary for a name over 64 characters', async () => {
      await inUkrainian();
      renderModal(true);
      fillValidForm();
      fireEvent.change(screen.getByLabelText(/Server Name/i), {
        target: { value: 'N'.repeat(65) },
      });

      create();

      expect(screen.getByText('UK назва до 64 символів')).toBeInTheDocument();
    });

    it('shows the RCON password length message from the dictionary', async () => {
      await inUkrainian();
      renderModal(true);
      fillValidForm();
      fireEvent.change(screen.getByLabelText(/RCON Password/i), { target: { value: '123' } });

      create();

      expect(screen.getByText('UK пароль RCON від 6 до 32 символів')).toBeInTheDocument();
    });

    it('shows the RCON password character message from the dictionary', async () => {
      await inUkrainian();
      renderModal(true);
      fillValidForm();
      fireEvent.change(screen.getByLabelText(/RCON Password/i), {
        target: { value: 'bad pass"word' },
      });

      create();

      expect(screen.getByText('UK пароль RCON: недопустимі символи')).toBeInTheDocument();
    });
  });

  describe('password strength bar (AC-2)', () => {
    it('shows an empty bar right under RCON Password and rates what is typed', () => {
      renderModal(true);
      const input = screen.getByLabelText(/RCON Password/i);
      const bar = screen.getByText('Password Strength');

      expect(screen.getByText('Empty')).toBeInTheDocument();
      expect(input.compareDocumentPosition(bar)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(bar.compareDocumentPosition(screen.getByLabelText(/Installation Path/i))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );

      fireEvent.change(input, { target: { value: 'aaaaaa' } });
      expect(screen.getByText('Weak')).toBeInTheDocument();
    });

    it('does not block creating a server with a weak RCON password', async () => {
      vi.mocked(apiClient.servers.create).mockReturnValue(new Promise(() => undefined));
      renderModal(true);
      fireEvent.change(screen.getByLabelText(/Server Name/i), { target: { value: 'Test' } });
      fireEvent.change(screen.getByLabelText(/RCON Password/i), { target: { value: 'aaaaaa' } });

      fireEvent.click(screen.getByRole('button', { name: /^Create Server$/i }));

      await waitFor(() =>
        expect(apiClient.servers.create).toHaveBeenCalledWith(
          expect.objectContaining({ rconPassword: 'aaaaaa' }),
        ),
      );
    });
  });
});
