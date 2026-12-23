import { describe, expect, it } from 'vitest';

import { MAX_TASK_ITEM_REASON_LENGTH, MAX_TASK_ITEMS } from '@aegis/api-contracts';

import { ModBatchProgress } from './mod-batch-progress';
import { REASON_TEXT } from './mod-failure';

const mod = (n: number, name = `Mod ${n}`, workshopId: string | null = `w${n}`) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  workshopId,
  name,
});

describe('ModBatchProgress', () => {
  it('starts with every mod queued, in order, and skips mods without a workshop id', () => {
    const batch = new ModBatchProgress([mod(1), mod(2, 'Local', null), mod(3)]);

    expect(batch.total).toBe(2);
    expect(batch.snapshotItems().map(i => [i.workshopId, i.stage])).toEqual([
      ['w1', 'queued'],
      ['w3', 'queued'],
    ]);
  });

  it('tracks two mods with the same display name as separate items keyed by workshop id', () => {
    const batch = new ModBatchProgress([mod(1, 'Same'), mod(2, 'Same')]);
    batch.fail('w1', { reasonCode: 'LINK_FAILED', reason: 'r' }, 'linking');

    expect(batch.counts()).toEqual({ done: 0, failed: 1 });
    expect(batch.isSettled('w1')).toBe(true);
    expect(batch.isSettled('w2')).toBe(false);
  });

  it('keeps only the first mod for a duplicate workshop id', () => {
    const batch = new ModBatchProgress([mod(1, 'A', 'dup'), mod(2, 'B', 'dup')]);
    expect(batch.total).toBe(1);
    expect(batch.snapshotItems()[0].name).toBe('A');
  });

  it('moves a mod through downloading and later stages until it succeeds', () => {
    const batch = new ModBatchProgress([mod(1)]);

    batch.begin('w1');
    expect(batch.snapshotItems()[0].stage).toBe('downloading');
    batch.setStage('w1', 'linking');
    expect(batch.snapshotItems()[0].stage).toBe('linking');
    batch.succeed('w1');

    expect(batch.snapshotItems()[0]).toMatchObject({ stage: 'done', outcome: 'done' });
    expect(batch.counts()).toEqual({ done: 1, failed: 0 });
  });

  it('does not change the stage of a settled mod', () => {
    const batch = new ModBatchProgress([mod(1), mod(2)]);
    batch.succeed('w1');
    batch.fail('w2', { reasonCode: 'LINK_FAILED', reason: 'r' }, 'linking');

    batch.setStage('w1', 'downloading');
    batch.begin('w2');

    expect(batch.snapshotItems().map(i => i.stage)).toEqual(['done', 'failed']);
  });

  it('ignores calls for an unknown workshop id', () => {
    const batch = new ModBatchProgress([mod(1)]);

    batch.begin('nope');
    batch.setStage('nope', 'keys');
    batch.succeed('nope');
    batch.fail('nope', { reasonCode: 'LINK_FAILED', reason: 'r' }, 'linking');

    expect(batch.isSettled('nope')).toBe(false);
    expect(batch.snapshotItems()[0].stage).toBe('queued');
    expect(batch.counts()).toEqual({ done: 0, failed: 0 });
  });

  it('records the failing stage, code and reason, and keeps the detail out of the item', () => {
    const batch = new ModBatchProgress([mod(1)]);
    batch.fail(
      'w1',
      { reasonCode: 'REAL_FOLDER_EXISTS', reason: 'text', detail: 'C:\\abs\\@Mod' },
      'linking',
    );

    const [item] = batch.snapshotItems();
    expect(item).toMatchObject({
      stage: 'failed',
      outcome: 'failed',
      failedAtStage: 'linking',
      reasonCode: 'REAL_FOLDER_EXISTS',
      reason: 'text',
    });
    expect(JSON.stringify(item)).not.toContain('abs');
    expect(batch.failedRecords()).toEqual([{ item, detail: 'C:\\abs\\@Mod' }]);
  });

  it('has no detail for a failure recorded without one', () => {
    const batch = new ModBatchProgress([mod(1)]);
    batch.fail('w1', { reasonCode: 'STEAMCMD_ITEM_ERROR', reason: 'Timeout' }, 'downloading');
    expect(batch.failedRecords()[0].detail).toBeUndefined();
  });

  it('caps a reason at 300 characters', () => {
    const batch = new ModBatchProgress([mod(1)]);
    batch.fail('w1', { reasonCode: 'STEAMCMD_ITEM_ERROR', reason: 'x'.repeat(900) }, 'downloading');
    expect(batch.snapshotItems()[0].reason).toHaveLength(MAX_TASK_ITEM_REASON_LENGTH);
  });

  it('replaces control characters in a failure reason with spaces and trims it', () => {
    const batch = new ModBatchProgress([mod(1)]);
    batch.fail(
      'w1',
      { reasonCode: 'STEAMCMD_ITEM_ERROR', reason: '\nTime\r\nout\t\u001b[0m\u0000 ' },
      'downloading',
    );

    const reason = batch.snapshotItems()[0].reason;
    expect(reason).not.toMatch(/\p{Cc}/u);
    expect(reason).toBe('Time out [0m');
  });

  describe('finalizeUnreported', () => {
    it('fails unreported mods with the exit code on a non-zero exit, at their last stage', () => {
      const batch = new ModBatchProgress([mod(1), mod(2), mod(3)]);
      batch.succeed('w1');
      batch.begin('w2');

      batch.finalizeUnreported({ code: 8 });

      const [done, started, queued] = batch.snapshotItems();
      expect(done.outcome).toBe('done');
      expect(started).toMatchObject({
        outcome: 'failed',
        reasonCode: 'STEAMCMD_EXIT',
        reason: 'SteamCMD exited with code 8',
        failedAtStage: 'downloading',
      });
      expect(queued).toMatchObject({ reasonCode: 'STEAMCMD_EXIT', failedAtStage: 'queued' });
    });

    it.each([0, null])('reports NO_RESULT when SteamCMD exited with %s', code => {
      const batch = new ModBatchProgress([mod(1)]);
      batch.finalizeUnreported({ code });
      expect(batch.snapshotItems()[0]).toMatchObject({
        reasonCode: 'NO_RESULT',
        reason: REASON_TEXT.NO_RESULT,
      });
    });

    it('keeps two same-named unreported mods as two failures', () => {
      const batch = new ModBatchProgress([mod(1, 'Same'), mod(2, 'Same')]);
      batch.finalizeUnreported({ code: 0 });
      expect(batch.counts()).toEqual({ done: 0, failed: 2 });
    });
  });

  describe('percent', () => {
    const sized = (n: number, sizeBytes: number | null) => ({ ...mod(n), sizeBytes });

    it('is null for an empty batch', () => {
      expect(new ModBatchProgress([]).percent()).toBeNull();
      expect(new ModBatchProgress([mod(1, 'Local', null)]).percent()).toBeNull();
    });

    it('is 0 while nothing has settled', () => {
      const batch = new ModBatchProgress([sized(1, 100), sized(2, 100)]);
      batch.begin('w1');
      expect(batch.percent()).toBe(0);
    });

    it('weights settled mods by their stored size', () => {
      const batch = new ModBatchProgress([sized(1, 300), sized(2, 100)]);
      batch.succeed('w1');
      expect(batch.percent()).toBe(75);
    });

    it('counts a failed mod as settled', () => {
      const batch = new ModBatchProgress([sized(1, 300), sized(2, 100)]);
      batch.fail('w2', { reasonCode: 'STEAMCMD_ITEM_ERROR', reason: 'r' }, 'downloading');
      expect(batch.percent()).toBe(25);
    });

    it('counts a mod settled by finalizeUnreported', () => {
      const batch = new ModBatchProgress([sized(1, 100), sized(2, 100)]);
      batch.succeed('w1');
      batch.finalizeUnreported({ code: 0 });
      expect(batch.percent()).toBe(99);
    });

    it('floors the share', () => {
      const batch = new ModBatchProgress([sized(1, 1), sized(2, 1), sized(3, 1)]);
      batch.succeed('w1');
      expect(batch.percent()).toBe(33);
    });

    it('uses the Success-line bytes instead of the stored size', () => {
      const batch = new ModBatchProgress([sized(1, 100), sized(2, 100)]);
      batch.succeed('w1', 300);
      expect(batch.percent()).toBe(75);
    });

    it.each([0, -5, 1.5, Number.MAX_SAFE_INTEGER + 2])(
      'keeps the stored size when the Success bytes are %s',
      bytes => {
        const batch = new ModBatchProgress([sized(1, 100), sized(2, 100)]);
        batch.succeed('w1', bytes);
        expect(batch.percent()).toBe(50);
      },
    );

    it('gives a mod of unknown size the average of the known weights', () => {
      const batch = new ModBatchProgress([sized(1, 100), sized(2, 300), sized(3, null)]);
      batch.succeed('w3');
      // average 200, total 600, settled 200
      expect(batch.percent()).toBe(33);
    });

    it('treats a zero or negative stored size as unknown', () => {
      const batch = new ModBatchProgress([sized(1, 0), sized(2, -4), sized(3, 100)]);
      batch.succeed('w3');
      expect(batch.percent()).toBe(33);
    });

    it('falls back to settled over total when no weight is known', () => {
      const batch = new ModBatchProgress([sized(1, null), mod(2), mod(3), mod(4)]);
      batch.succeed('w1');
      expect(batch.percent()).toBe(25);
    });

    it('never reports 100 while running, even when everything settled', () => {
      const batch = new ModBatchProgress([sized(1, 10), sized(2, 10)]);
      batch.succeed('w1');
      batch.succeed('w2');
      expect(batch.percent()).toBe(99);
      expect(new ModBatchProgress([mod(1)]).percent()).toBe(0);
      const unweighted = new ModBatchProgress([mod(1)]);
      unweighted.succeed('w1');
      expect(unweighted.percent()).toBe(99);
    });

    it('does not decrease across reads while later mods settle', () => {
      const batch = new ModBatchProgress([sized(1, 100), sized(2, 100), sized(3, 100)]);
      const seen: (number | null)[] = [batch.percent()];
      batch.succeed('w1');
      seen.push(batch.percent());
      batch.succeed('w2', 1);
      seen.push(batch.percent());
      batch.fail('w3', { reasonCode: 'LINK_FAILED', reason: 'r' }, 'linking');
      seen.push(batch.percent());

      expect(seen).toEqual([...seen].sort((x, y) => (x ?? 0) - (y ?? 0)));
      expect(seen.at(-1)).toBe(99);
    });
  });

  describe('stageStartedAt', () => {
    it('is absent while queued and stamped when the stage changes', () => {
      const times = ['2026-01-01T00:00:01.000Z', '2026-01-01T00:00:09.000Z'];
      const batch = new ModBatchProgress([mod(1)], {
        now: () => new Date(times.shift() ?? ''),
      });
      expect(batch.snapshotItems()[0]).not.toHaveProperty('stageStartedAt');

      batch.begin('w1');
      expect(batch.snapshotItems()[0].stageStartedAt).toBe('2026-01-01T00:00:01.000Z');

      batch.setStage('w1', 'linking');
      expect(batch.snapshotItems()[0].stageStartedAt).toBe('2026-01-01T00:00:09.000Z');
    });

    it('keeps the stamp when the same stage is set again', () => {
      let tick = 0;
      const batch = new ModBatchProgress([mod(1)], {
        now: () => {
          tick += 1;
          return new Date(Date.UTC(2026, 0, 1, 0, 0, tick));
        },
      });
      batch.begin('w1');
      const first = batch.snapshotItems()[0].stageStartedAt;
      batch.setStage('w1', 'downloading');
      batch.begin('w1');
      expect(batch.snapshotItems()[0].stageStartedAt).toBe(first);
    });

    it('stamps done and failed too', () => {
      const batch = new ModBatchProgress([mod(1), mod(2)], {
        now: () => new Date('2026-01-01T00:00:00.000Z'),
      });
      batch.succeed('w1');
      batch.fail('w2', { reasonCode: 'LINK_FAILED', reason: 'r' }, 'linking');
      expect(batch.snapshotItems().map(i => i.stageStartedAt)).toEqual([
        '2026-01-01T00:00:00.000Z',
        '2026-01-01T00:00:00.000Z',
      ]);
    });

    it('defaults to the real clock', () => {
      const batch = new ModBatchProgress([mod(1)]);
      batch.begin('w1');
      expect(Number.isNaN(Date.parse(batch.snapshotItems()[0].stageStartedAt ?? ''))).toBe(false);
    });
  });

  describe('progressPatch', () => {
    it('has no current mod before any mod began', () => {
      const batch = new ModBatchProgress([mod(1), mod(2)]);
      const patch = batch.progressPatch();

      expect(patch).toMatchObject({ percent: 0, completedItems: 0, totalItems: 2 });
      expect(patch.items).toHaveLength(2);
      expect(patch).not.toHaveProperty('currentIndex');
      expect(patch).not.toHaveProperty('currentItem');
    });

    it('carries the 1-based position, name, counts and items of the current mod', () => {
      const batch = new ModBatchProgress([mod(1), mod(2, 'Second'), mod(3)]);
      batch.begin('w1');
      batch.succeed('w1');
      batch.begin('w2');

      const patch = batch.progressPatch();
      expect(patch).toMatchObject({
        currentIndex: 2,
        currentItem: 'Second',
        completedItems: 1,
        totalItems: 3,
      });
      expect(patch.items?.map(i => i.stage)).toEqual(['done', 'downloading', 'queued']);
    });

    it('keeps the last begun mod as the current one after it settles', () => {
      const batch = new ModBatchProgress([mod(1), mod(2)]);
      batch.begin('w2');
      batch.succeed('w2');
      expect(batch.progressPatch()).toMatchObject({ currentIndex: 2, completedItems: 1 });
    });

    it('is bounded to the item cap for a large batch', () => {
      const batch = new ModBatchProgress(
        Array.from({ length: MAX_TASK_ITEMS + 5 }, (_, i) => mod(i + 1)),
      );
      expect(batch.progressPatch().items).toHaveLength(MAX_TASK_ITEMS);
      expect(batch.progressPatch().totalItems).toBe(MAX_TASK_ITEMS + 5);
    });
  });

  describe('snapshotItems', () => {
    it('returns copies that do not follow later changes', () => {
      const batch = new ModBatchProgress([mod(1)]);
      const snapshot = batch.snapshotItems();
      batch.succeed('w1');
      expect(snapshot[0].stage).toBe('queued');
    });

    it('is capped at 500 items while the batch keeps counting all of them', () => {
      const batch = new ModBatchProgress(
        Array.from({ length: MAX_TASK_ITEMS + 5 }, (_, i) => mod(i + 1)),
      );
      expect(batch.total).toBe(MAX_TASK_ITEMS + 5);
      expect(batch.snapshotItems()).toHaveLength(MAX_TASK_ITEMS);
      expect(batch.allItems()).toHaveLength(MAX_TASK_ITEMS + 5);
    });
  });
});
