import {
  type BackgroundTaskItemDto,
  type BackgroundTaskProgressDto,
  MAX_TASK_ITEMS,
  type ModTaskStage,
} from '@aegis/api-contracts';

import { type ModFailure, REASON_TEXT, sanitizeReason } from './mod-failure';

export interface BatchMod {
  id: string;
  workshopId: string | null;
  name: string;
  sizeBytes?: number | null;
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
  /** Known weight per workshop id: the stored size, replaced by the Success-line bytes. */
  private readonly weights = new Map<string, number>();
  private readonly now: () => Date;
  private currentItem: BackgroundTaskItemDto | null = null;
  private lastPercent = 0;

  constructor(mods: readonly BatchMod[], options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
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
      if (mod.sizeBytes && mod.sizeBytes > 0) this.weights.set(mod.workshopId, mod.sizeBytes);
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
    const item = this.byWorkshopId.get(workshopId);
    if (item) this.currentItem = item;
    this.setStage(workshopId, 'downloading');
  }

  public setStage(workshopId: string, stage: ModTaskStage): void {
    const item = this.byWorkshopId.get(workshopId);
    if (item && !this.isSettled(workshopId)) this.moveTo(item, stage);
  }

  /** `bytes` (a positive safe integer from the Success line) replaces the mod's size estimate. */
  public succeed(workshopId: string, bytes?: number): void {
    const item = this.byWorkshopId.get(workshopId);
    if (!item) return;
    if (bytes !== undefined && Number.isSafeInteger(bytes) && bytes > 0) {
      this.weights.set(workshopId, bytes);
    }
    this.moveTo(item, 'done');
    item.outcome = 'done';
  }

  public fail(workshopId: string, failure: ModFailure, failedAtStage: ModTaskStage): void {
    const item = this.byWorkshopId.get(workshopId);
    if (!item) return;
    this.moveTo(item, 'failed');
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

  /**
   * Size-weighted share of settled (done or failed) mods, floored and held to 0..99 so only the
   * registry reports 100. Never decreases. `null` for an empty batch.
   */
  public percent(): number | null {
    if (this.total === 0) return null;
    const ratio = this.weights.size > 0 ? this.weightedRatio() : this.settledCount() / this.total;
    this.lastPercent = Math.min(99, Math.max(this.lastPercent, Math.floor(100 * ratio)));
    return this.lastPercent;
  }

  /** The patch every progress update carries: percent, position, counts, current mod and items. */
  public progressPatch(): Pick<
    BackgroundTaskProgressDto,
    'percent' | 'currentIndex' | 'completedItems' | 'totalItems' | 'currentItem' | 'items'
  > {
    const current = this.currentItem;
    const position = current ? { currentIndex: this.items.indexOf(current) + 1 } : {};
    return {
      percent: this.percent(),
      completedItems: this.settledCount(),
      totalItems: this.total,
      items: this.snapshotItems(),
      ...position,
      ...(current ? { currentItem: current.name } : {}),
    };
  }

  private moveTo(item: BackgroundTaskItemDto, stage: ModTaskStage): void {
    if (item.stage === stage) return;
    item.stage = stage;
    item.stageStartedAt = this.now().toISOString();
  }

  private settledCount(): number {
    return this.items.filter(item => item.stage === 'done' || item.stage === 'failed').length;
  }

  private weightedRatio(): number {
    const known = [...this.weights.values()];
    const average = Math.round(known.reduce((sum, w) => sum + w, 0) / known.length);
    let total = 0;
    let settled = 0;
    for (const item of this.items) {
      const weight = this.weights.get(item.workshopId) ?? average;
      total += weight;
      if (item.stage === 'done' || item.stage === 'failed') settled += weight;
    }
    return settled / total;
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
