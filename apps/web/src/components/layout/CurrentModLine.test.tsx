import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { BackgroundTaskDto, BackgroundTaskItemDto } from '@aegis/api-contracts';

import { CurrentModLine } from './CurrentModLine';

const STARTED = '2026-12-23T10:00:00.000Z';
const NOW = Date.parse(STARTED) + 80_000;

const item = (overrides: Partial<BackgroundTaskItemDto> = {}): BackgroundTaskItemDto => ({
  modId: '00000000-0000-4000-8000-000000000001',
  workshopId: '1',
  name: 'Community Framework',
  stage: 'downloading',
  stageStartedAt: STARTED,
  ...overrides,
});

const task = (items?: BackgroundTaskItemDto[]): BackgroundTaskDto => ({
  id: '33333333-3333-4333-8333-333333333333',
  kind: 'mod_batch_download',
  serverId: 'srv-1',
  label: 'Downloading mods',
  state: 'running',
  progress: { percent: 10, phase: 'downloading', ...(items ? { items } : {}) },
  message: null,
  errorCode: null,
  startedAt: STARTED,
  finishedAt: null,
});

describe('CurrentModLine', () => {
  it('shows the current mod name with its stage and elapsed time', () => {
    render(<CurrentModLine task={task([item()])} now={NOW} />);

    expect(screen.getByText('Community Framework')).toBeInTheDocument();
    expect(screen.getByText('Downloading, 1m 20s')).toBeInTheDocument();
    expect(screen.getByTitle('Now: Community Framework')).toBeInTheDocument();
  });

  it('renders a decorative spinner: no status region and no Loading text', () => {
    render(<CurrentModLine task={task([item()])} now={NOW} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
  });

  it('shows no percentage for the mod (UX-31)', () => {
    const { container } = render(<CurrentModLine task={task([item()])} now={NOW} />);
    expect(container.textContent).not.toContain('%');
  });

  it('shows the stage without time when the start time is unknown', () => {
    render(<CurrentModLine task={task([item({ stageStartedAt: undefined })])} now={NOW} />);
    expect(screen.getByText('Downloading')).toBeInTheDocument();
  });

  it('follows the first active mod, not queued or finished ones', () => {
    render(
      <CurrentModLine
        task={task([
          item({ name: 'Finished', stage: 'done' }),
          item({ name: 'Linking one', stage: 'linking' }),
          item({ name: 'Waiting', stage: 'queued', stageStartedAt: undefined }),
        ])}
        now={NOW}
      />,
    );
    expect(screen.getByText('Linking one')).toBeInTheDocument();
    expect(screen.queryByText('Finished')).not.toBeInTheDocument();
    expect(screen.queryByText('Waiting')).not.toBeInTheDocument();
  });

  it.each([
    ['an old payload without items', undefined],
    ['no mod in an active stage', [item({ stage: 'queued' })]],
  ])('renders nothing for %s', (_name, items) => {
    const { container } = render(<CurrentModLine task={task(items)} now={NOW} />);
    expect(container).toBeEmptyDOMElement();
  });
});
