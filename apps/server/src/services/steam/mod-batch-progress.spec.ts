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
