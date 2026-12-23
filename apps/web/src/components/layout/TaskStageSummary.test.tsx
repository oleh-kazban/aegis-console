import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { BackgroundTaskDto, BackgroundTaskItemDto, ModTaskStage } from '@aegis/api-contracts';

import { TaskStageSummary } from './TaskStageSummary';

const STARTED = '2026-12-23T10:00:00.000Z';
const NOW = Date.parse(STARTED) + 80_000;

let counter = 0;
const item = (
  stage: ModTaskStage,
  extra: Partial<BackgroundTaskItemDto> = {},
): BackgroundTaskItemDto => {
  counter += 1;
  return {
    modId: `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    workshopId: String(counter),
    name: `Mod ${counter}`,
    stage,
    ...extra,
  };
};
const queued = (n: number) => Array.from({ length: n }, () => item('queued'));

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

const chips = () =>
  within(screen.getByRole('list', { name: /mods installed/ }))
    .getAllByRole('listitem')
    .map(li => li.textContent);

const rowNames = () => screen.queryAllByText(/^Mod \d+$/).map(el => el.textContent);

describe('TaskStageSummary', () => {
  it.each([
    ['an old payload without items', undefined],
    ['an empty items list', []],
  ])('renders nothing for %s', (_name, items) => {
    const { container } = render(<TaskStageSummary task={task(items)} now={NOW} withList />);
    expect(container).toBeEmptyDOMElement();
  });

  describe('chips (UX-3)', () => {
    it('shows a chip with a count per stage in stage order and hides zero counts', () => {
      render(
        <TaskStageSummary
          task={task([
            item('done'),
            item('done'),
            item('queued'),
            item('failed'),
            item('downloading'),
          ])}
          now={NOW}
        />,
      );

      expect(chips()).toEqual(['Queued 1', 'Downloading 1', 'Done 2', 'Failed 1']);
    });

    it('labels the chip list with the installed count', () => {
      render(
        <TaskStageSummary task={task([item('done'), item('queued'), item('queued')])} now={NOW} />,
      );
      expect(screen.getByRole('list', { name: '1 of 3 mods installed' })).toBeInTheDocument();
    });

    it('shows no mod list without withList', () => {
      render(<TaskStageSummary task={task(queued(3))} now={NOW} />);
      expect(screen.queryByText('Mod 1')).not.toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('shows no percent text', () => {
      const { container } = render(
        <TaskStageSummary task={task([item('downloading'), item('queued')])} now={NOW} withList />,
      );
      expect(container.textContent).not.toContain('%');
    });
  });

  describe('list size rules (UX-4)', () => {
    it('is expanded for 8 mods', () => {
      render(<TaskStageSummary task={task(queued(8))} now={NOW} withList />);

      const toggle = screen.getByRole('button', { name: 'Hide mods' });
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(rowNames()).toHaveLength(8);
    });

    it('is collapsed behind "Show mods (9)" for 9 mods and expands on click', () => {
      render(<TaskStageSummary task={task(queued(9))} now={NOW} withList />);

      const toggle = screen.getByRole('button', { name: 'Show mods (9)' });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).toHaveAttribute('aria-controls');
      expect(rowNames()).toHaveLength(0);

      fireEvent.click(toggle);
      const hide = screen.getByRole('button', { name: 'Hide mods' });
      expect(hide).toHaveAttribute('aria-expanded', 'true');
      expect(rowNames()).toHaveLength(9);

      fireEvent.click(hide);
      expect(screen.getByRole('button', { name: 'Show mods (9)' })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      expect(rowNames()).toHaveLength(0);
    });

    it('points aria-controls at the list container', () => {
      const { container } = render(<TaskStageSummary task={task(queued(9))} now={NOW} withList />);
      const id = screen
        .getByRole('button', { name: 'Show mods (9)' })
        .getAttribute('aria-controls');
      expect(container.querySelector(`[id="${id}"]`)).not.toBeNull();
    });

    it('shows at most 50 rows and then "and N more"', () => {
      render(<TaskStageSummary task={task(queued(60))} now={NOW} withList />);
      fireEvent.click(screen.getByRole('button', { name: 'Show mods (60)' }));

      expect(rowNames()).toHaveLength(50);
      expect(screen.getByText('and 10 more')).toBeInTheDocument();
    });

    it('shows no "and N more" at exactly 50 rows', () => {
      render(<TaskStageSummary task={task(queued(50))} now={NOW} withList />);
      fireEvent.click(screen.getByRole('button', { name: 'Show mods (50)' }));

      expect(rowNames()).toHaveLength(50);
      expect(screen.queryByText(/and \d+ more/)).not.toBeInTheDocument();
    });
  });

  describe('rows', () => {
    it('orders active, failed, queued and hides done mods', () => {
      render(
        <TaskStageSummary
          task={task([
            item('queued', { name: 'Q1' }),
            item('done', { name: 'D1' }),
            item('failed', { name: 'F1' }),
            item('linking', { name: 'L1' }),
            item('queued', { name: 'Q2' }),
          ])}
          now={NOW}
          withList
        />,
      );

      const text = screen.getAllByText(/^[QDFL]\d$/).map(el => el.textContent);
      expect(text).toEqual(['L1', 'F1', 'Q1', 'Q2']);
    });

    it('shows finished mods last after "Show finished"', () => {
      render(
        <TaskStageSummary
          task={task([item('done', { name: 'D1' }), item('queued', { name: 'Q1' })])}
          now={NOW}
          withList
        />,
      );
      expect(screen.queryByText('D1')).not.toBeInTheDocument();

      const toggle = screen.getByRole('button', { name: 'Show finished' });
      expect(toggle).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(toggle);

      expect(screen.getByRole('button', { name: 'Show finished' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(screen.getAllByText(/^[QD]\d$/).map(el => el.textContent)).toEqual(['Q1', 'D1']);
    });

    it('offers "Show finished" only when a mod is done', () => {
      render(<TaskStageSummary task={task(queued(2))} now={NOW} withList />);
      expect(screen.queryByRole('button', { name: 'Show finished' })).not.toBeInTheDocument();
    });

    it('shows the elapsed time only on the current mod row', () => {
      render(
        <TaskStageSummary
          task={task([
            item('downloading', { name: 'Cur', stageStartedAt: STARTED }),
            item('linking', { name: 'Other', stageStartedAt: STARTED }),
            item('queued', { name: 'Wait' }),
            item('failed', { name: 'Bad', stageStartedAt: STARTED }),
          ])}
          now={NOW}
          withList
        />,
      );

      const rowOf = (name: string) => screen.getByText(name).closest('li') as HTMLElement;
      expect(within(rowOf('Cur')).getByText('Downloading, 1m 20s')).toBeInTheDocument();
      expect(within(rowOf('Other')).getByText('Linking')).toBeInTheDocument();
      expect(within(rowOf('Wait')).getByText('Queued')).toBeInTheDocument();
      expect(within(rowOf('Bad')).getByText('Failed')).toBeInTheDocument();
    });

    it('puts the failure reason in the title of a failed row only', () => {
      render(
        <TaskStageSummary
          task={task([
            item('failed', { name: 'Bad', reason: 'No subscription' }),
            item('queued', { name: 'Wait', reason: 'ignored' }),
          ])}
          now={NOW}
          withList
        />,
      );

      expect(screen.getByText('Bad').closest('li')).toHaveAttribute('title', 'No subscription');
      expect(screen.getByText('Wait').closest('li')).not.toHaveAttribute('title');
    });
  });
});
