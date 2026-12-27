import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient, ApiError } from '@aegis/api-client';
import type { BackgroundTaskDto } from '@aegis/api-contracts';

import { RunningTasksIndicator } from './RunningTasksIndicator';

const useNowSpy = vi.hoisted(() => vi.fn());
vi.mock('@aegis/web/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/web/core')>();
  useNowSpy.mockImplementation(actual.useNow);
  return { ...actual, useNow: useNowSpy };
});

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn(), success: vi.fn() }),
);
vi.mock('@aegis/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@aegis/ui')>()),
  showToast: toast,
}));

// The pill's accessible name is its visible text (no aria-label).
const PILL_NAME = /running|Downloading/;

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

    const pill = await screen.findByRole('button', { name: /1 running$/ });
    expect(pill).not.toHaveAttribute('aria-label');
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

    await user.click(await screen.findByRole('button', { name: PILL_NAME }));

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

    await user.click(await screen.findByRole('button', { name: PILL_NAME }));

    expect(screen.getByText('Waiting for Steam')).toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });

  it('cancels the task by id', async () => {
    const user = userEvent.setup();
    const cancel = vi.spyOn(apiClient.tasks, 'cancel').mockResolvedValue({ success: true });
    renderIndicator();

    await user.click(await screen.findByRole('button', { name: PILL_NAME }));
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

    await user.click(await screen.findByRole('button', { name: PILL_NAME }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveAttribute('aria-busy', 'true'),
    );
  });

  it('raises an error toast when cancelling fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient.tasks, 'cancel').mockRejectedValue(new ApiError('boom', 500));
    renderIndicator();

    await user.click(await screen.findByRole('button', { name: PILL_NAME }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toBe('Failed to Cancel Task');
  });

  describe('batch progress and stages (AC-19, AC-27)', () => {
    const STARTED = '2026-12-23T10:00:00.000Z';
    const items = [
      {
        modId: '00000000-0000-4000-8000-000000000001',
        workshopId: '1',
        name: 'Community Framework',
        stage: 'downloading' as const,
        stageStartedAt: STARTED,
      },
      {
        modId: '00000000-0000-4000-8000-000000000002',
        workshopId: '2',
        name: 'Queued Mod',
        stage: 'queued' as const,
      },
    ];
    const batch = (overrides: Partial<BackgroundTaskDto> = {}) =>
      makeTask({
        message: 'Downloading 1 of 31 mods: Community Framework',
        progress: {
          percent: 42,
          phase: 'downloading',
          currentIndex: 1,
          totalItems: 31,
          completedItems: 0,
          items,
        },
        ...overrides,
      });
    const open = async () => {
      fireEvent.click(await screen.findByRole('button', { name: PILL_NAME }));
    };

    it('shows "Downloading N of X mods" in the pill and N/X for narrow screens', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
        tasks: [batch({ progress: { ...batch().progress, currentIndex: 3 } })],
      });
      renderIndicator();

      const pill = await screen.findByRole('button', { name: PILL_NAME });
      const full = within(pill).getByText('Downloading 3 of 31 mods');
      const compact = within(pill).getByText('3/31');
      expect(full).toHaveClass('hidden', 'sm:inline');
      expect(compact).toHaveClass('sm:hidden');
      expect(pill.textContent).not.toContain('%');
    });

    it('shows "N running" for two or more tasks', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
        tasks: [batch(), batch({ id: '44444444-4444-4444-8444-444444444444' })],
      });
      renderIndicator();

      const pill = await screen.findByRole('button', { name: /2 running$/ });
      expect(pill).toHaveTextContent('2 running');
      expect(pill).not.toHaveTextContent('Downloading');
    });

    it('shows "N running" for a task that has no position yet', async () => {
      renderIndicator();
      const pill = await screen.findByRole('button', { name: PILL_NAME });
      expect(pill).toHaveTextContent('1 running');
    });

    it('keeps the value on an active bar and marks it busy', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [batch()] });
      renderIndicator();
      await open();

      const bar = screen.getByRole('progressbar', { name: 'Downloading CF' });
      expect(bar).toHaveAttribute('aria-valuenow', '42');
      expect(bar).toHaveAttribute('aria-valuetext', '42%, in progress');
      expect(screen.getByText('42%')).toBeInTheDocument();
      expect(screen.queryByText('42%, in progress')).not.toBeInTheDocument();
      expect(bar).toHaveAttribute('aria-busy', 'true');
      expect(bar.querySelector('.animate-progress-shimmer')).not.toBeNull();
    });

    it('shows a real 0 with the shimmer when nothing has settled', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
        tasks: [batch({ progress: { ...batch().progress, percent: 0 } })],
      });
      renderIndicator();
      await open();

      const bar = screen.getByRole('progressbar', { name: 'Downloading CF' });
      expect(bar).toHaveAttribute('aria-valuenow', '0');
      expect(bar).toHaveAttribute('aria-busy', 'true');
    });

    it('uses an indeterminate bar without a number only when the percent is null', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
        tasks: [batch({ progress: { ...batch().progress, percent: null } })],
      });
      renderIndicator();
      await open();

      const bar = screen.getByRole('progressbar', { name: 'Downloading CF' });
      expect(bar).not.toHaveAttribute('aria-valuenow');
      expect(bar).not.toHaveAttribute('aria-busy');
      expect(bar.querySelector('.animate-progress-indeterminate')).not.toBeNull();
    });

    it('rounds a fractional percent for the label', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
        tasks: [batch({ progress: { ...batch().progress, percent: 41.6 } })],
      });
      renderIndicator();
      await open();

      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '42%, in progress');
    });

    it('shows the current mod with its stage and chips, and no per-mod percent', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [batch()] });
      renderIndicator();
      await open();

      const panel = screen.getByRole('region', { name: 'Background Tasks' });
      expect(within(panel).getAllByText('Community Framework').length).toBeGreaterThan(0);
      expect(within(panel).getByRole('list', { name: /mods installed/ })).toHaveTextContent(
        'Downloading 1',
      );
      const mentionsPercent = within(panel)
        .queryAllByText(/%/)
        .filter(el => el.getAttribute('role') !== 'progressbar');
      expect(mentionsPercent.map(el => el.textContent)).toEqual(['42%']);
    });

    it('renders only the message line and the bar for an old payload without items', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
        tasks: [makeTask({ message: 'Working' })],
      });
      renderIndicator();
      await open();

      const panel = screen.getByRole('region', { name: 'Background Tasks' });
      expect(within(panel).getByText('Working')).toBeInTheDocument();
      expect(within(panel).queryByRole('list')).not.toBeInTheDocument();
      expect(within(panel).queryByText(/Now:/)).not.toBeInTheDocument();
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-busy', 'true');
    });

    it('keeps the elapsed timer out of the polite live message line', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [batch()] });
      renderIndicator();
      await open();

      const live = screen.getByText('Downloading 1 of 31 mods: Community Framework');
      expect(live).toHaveAttribute('aria-live', 'polite');
      expect(live).toHaveAttribute('aria-atomic', 'true');
      expect(live.textContent).not.toMatch(/\ds\b/);
      const timers = screen.getAllByText(/^Downloading, /);
      expect(timers.length).toBeGreaterThan(0);
      for (const timer of timers) {
        expect(live.contains(timer)).toBe(false);
        expect(timer.closest('[aria-live]')).toBeNull();
      }
    });

    it('runs the 1 s timer only while the panel is open and a mod is current', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [batch()] });
      renderIndicator();
      await screen.findByRole('button', { name: PILL_NAME });
      expect(useNowSpy).toHaveBeenLastCalledWith(1000, false);

      await open();
      expect(useNowSpy).toHaveBeenLastCalledWith(1000, true);
    });

    it('does not run the timer when no mod is current', async () => {
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
        tasks: [batch({ progress: { ...batch().progress, items: [items[1]] } })],
      });
      renderIndicator();
      await open();

      expect(useNowSpy).toHaveBeenLastCalledWith(1000, false);
    });

    it('closes the panel on Escape and returns focus to the pill (UX-25)', async () => {
      const user = userEvent.setup();
      vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [batch()] });
      renderIndicator();
      const pill = await screen.findByRole('button', { name: PILL_NAME });
      await user.click(pill);
      screen.getByRole('button', { name: 'Close' }).focus();

      await user.keyboard('{Escape}');

      expect(screen.queryByRole('region', { name: 'Background Tasks' })).not.toBeInTheDocument();
      expect(pill).toHaveFocus();
      expect(pill).toHaveAttribute('aria-expanded', 'false');
    });

    it('ignores Escape while the panel is closed', async () => {
      renderIndicator();
      const pill = await screen.findByRole('button', { name: PILL_NAME });
      expect(pill).not.toHaveFocus();
      fireEvent.keyDown(pill, { key: 'Escape' });
      expect(pill).not.toHaveFocus();
      expect(pill).toHaveAttribute('aria-expanded', 'false');
    });
  });
});

describe('RunningTasksIndicator cancel in committed phases', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['unpacking', true],
    ['replacing', false],
    ['deleting', false],
  ])('in the %s phase offers Cancel: %s', async (phase, offered) => {
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({
      tasks: [makeTask({ kind: 'server_restore', progress: { percent: null, phase } })],
    });
    renderIndicator();

    fireEvent.click(await screen.findByRole('button', { name: PILL_NAME }));

    expect(Boolean(screen.queryByRole('button', { name: 'Cancel' }))).toBe(offered);
  });

  it('keeps focus on the task row when Cancel disappears under it', async () => {
    vi.spyOn(apiClient.tasks, 'list').mockResolvedValue({ tasks: [makeTask()] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <RunningTasksIndicator />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: PILL_NAME }));
    screen.getByRole('button', { name: 'Cancel' }).focus();

    client.setQueryData(['tasks'], {
      tasks: [makeTask({ progress: { percent: null, phase: 'replacing' } })],
    });

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull());
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toHaveTextContent('Downloading CF');
  });
});
