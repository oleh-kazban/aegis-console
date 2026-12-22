import {
  type BackgroundTaskItemDto,
  MAX_TASK_ITEMS,
  type ModTaskStage,
} from '@aegis/api-contracts';

import { type ModFailure, REASON_TEXT, sanitizeReason } from './mod-failure';

export interface BatchMod {
  id: string;
  workshopId: string | null;
  name: string;
}

export interface FailedModRecord {
  item: BackgroundTaskItemDto;
  detail?: string;
}

/** Pure per-mod state of one SteamCMD batch (no I/O). Items are keyed by workshop id. */
export class ModBatchProgress {
  private readonly items: BackgroundTaskItemDto[] = [];
  private readonly byWorkshopId = new Map<string, BackgroundTaskItemDto>();
  private readonly details = new Map<string, string>();

  constructor(mods: readonly BatchMod[]) {
    for (const mod of mods) {
      if (!mod.workshopId || this.byWorkshopId.has(mod.workshopId)) continue;
      const item: BackgroundTaskItemDto = {
        modId: mod.id,
        workshopId: mod.workshopId,
        name: mod.name,
        stage: 'queued',
      };
      this.items.push(item);
      this.byWorkshopId.set(mod.workshopId, item);
    }
  }

  public get total(): number {
    return this.items.length;
  }

  public isSettled(workshopId: string): boolean {
    const stage = this.byWorkshopId.get(workshopId)?.stage;
    return stage === 'done' || stage === 'failed';
  }

  public begin(workshopId: string): void {
    this.setStage(workshopId, 'downloading');
  }

  public setStage(workshopId: string, stage: ModTaskStage): void {
    const item = this.byWorkshopId.get(workshopId);
    if (item && !this.isSettled(workshopId)) item.stage = stage;
  }

  public succeed(workshopId: string): void {
    const item = this.byWorkshopId.get(workshopId);
    if (!item) return;
    item.stage = 'done';
    item.outcome = 'done';
  }

  public fail(workshopId: string, failure: ModFailure, failedAtStage: ModTaskStage): void {
    const item = this.byWorkshopId.get(workshopId);
    if (!item) return;
    item.stage = 'failed';
    item.outcome = 'failed';
    item.failedAtStage = failedAtStage;
    item.reasonCode = failure.reasonCode;
    item.reason = sanitizeReason(failure.reason);
    if (failure.detail !== undefined) this.details.set(workshopId, failure.detail);
  }

  /** Marks every mod SteamCMD never reported on as failed (replaces the old name-based merge). */
  public finalizeUnreported(exit: { code: number | null }): void {
    const exited = exit.code !== null && exit.code !== 0;
    for (const item of this.items) {
      if (item.stage === 'done' || item.stage === 'failed') continue;
      this.fail(
        item.workshopId,
        exited
          ? { reasonCode: 'STEAMCMD_EXIT', reason: `SteamCMD exited with code ${exit.code}` }
          : { reasonCode: 'NO_RESULT', reason: REASON_TEXT.NO_RESULT },
        item.stage,
      );
    }
  }

  /** Copies of the items, capped for the DTO. */
  public snapshotItems(): BackgroundTaskItemDto[] {
    return this.items.slice(0, MAX_TASK_ITEMS).map(item => ({ ...item }));
  }

  public allItems(): readonly BackgroundTaskItemDto[] {
    return this.items;
  }

  public failedRecords(): FailedModRecord[] {
    return this.items
      .filter(item => item.outcome === 'failed')
      .map(item => ({ item: { ...item }, detail: this.details.get(item.workshopId) }));
  }

  public counts(): { done: number; failed: number } {
    let done = 0;
    let failed = 0;
    for (const item of this.items) {
      if (item.outcome === 'done') done += 1;
      else if (item.outcome === 'failed') failed += 1;
    }
    return { done, failed };
  }
}
