import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { BackgroundTaskDto } from '@aegis/api-contracts';

import { RunningTasksIndicator } from './RunningTasksIndicator';

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn(), success: vi.fn() }),
);
vi.mock('@aegis/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/ui')>()),
  showToast: toast,
}));

function makeTask(overrides: Partial<BackgroundTaskDto> = {}): BackgroundTaskDto {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'mod_download',
    serverId: 'srv-1',
    label: 'Downloading CF',
    state: 'running',
    progress: { percent: 25, phase: 'downloading' },
    message: null,
    errorCode: null,
    startedAt: '2026-12-20T10:00:00.000Z',
    finishedAt: null,
    ...overrides,
  };
}

function renderIndicator() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <RunningTasksIndicator />
    </QueryClientProvider>,
  );
}

describe('RunningTasksIndicator', () => {
  beforeEach(() => {
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [makeTask()] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders nothing without a query client', () => {
    const { container } = render(<RunningTasksIndicator />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when no task is running', async () => {
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
      tasks: [makeTask({ state: 'succeeded' })],
    });

    const { container } = renderIndicator();

    await waitFor(() => expect(apiClient.tasks.list).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the running count and toggles the panel', async () => {
    const user = userEvent.setup();
    renderIndicator();

    const pill = await screen.findByRole('button', { name: '1 background task(s) running' });
    expect(pill).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'Background Tasks' })).not.toBeInTheDocument();

    await user.click(pill);
    expect(pill).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: 'Background Tasks' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'Background Tasks' })).not.toBeInTheDocument();
  });

  it('lists the task label, phase and progress', async () => {
    const user = userEvent.setup();
    renderIndicator();

    await user.click(await screen.findByRole('button', { name: /background task/ }));

    expect(screen.getByText('Downloading CF')).toBeInTheDocument();
    expect(screen.getByText('downloading')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Downloading CF' })).toBeInTheDocument();
  });

  it('shows the task message instead of the phase and hides the value when percent is unknown', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
      tasks: [makeTask({ message: 'Waiting for Steam', progress: { percent: null, phase: 'x' } })],
    });
    renderIndicator();

    await user.click(await screen.findByRole('button', { name: /background task/ }));

    expect(screen.getByText('Waiting for Steam')).toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });

  it('cancels the task by id', async () => {
    const user = userEvent.setup();
    const cancel = vi.spyOn(apiClient.tasks, 'cancel').mockResolvedValue({ success: true });
    renderIndicator();

    await user.click(await screen.findByRole('button', { name: /background task/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(cancel).toHaveBeenCalledWith('33333333-3333-4333-8333-333333333333'),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('shows the cancel button busy while the cancel request is pending', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.tasks, 'cancel').mockReturnValue(new Promise(() => undefined));
    renderIndicator();

    await user.click(await screen.findByRole('button', { name: /background task/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveAttribute('aria-busy', 'true'),
    );
  });

  it('raises an error toast when cancelling fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.tasks, 'cancel').mockRejectedValue(new ApiError('boom', 500));
    renderIndicator();

    await user.click(await screen.findByRole('button', { name: /background task/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toBe('Failed to Cancel Task');
  });
});
