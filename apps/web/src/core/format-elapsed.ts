import type { BackgroundTaskItemDto, ModTaskStage } from '@aegis/api-contracts';

import { i18n } from './i18n';

const CURRENT_STAGES: readonly ModTaskStage[] = ['downloading', 'linking', 'keys'];

/** The item SteamCMD is working on now (a stage that is neither queued nor final). */
export function findCurrentItem(
  items: readonly BackgroundTaskItemDto[] | undefined,
): BackgroundTaskItemDto | undefined {
  return items?.find(item => CURRENT_STAGES.includes(item.stage));
}

/** Formats a duration as `45s`, `1m 20s` or `1h 2m`; a negative value shows `0s`. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return i18n.t('shell.tasks.elapsed.hours', { h, m });
  if (m > 0) return i18n.t('shell.tasks.elapsed.minutes', { m, s });
  return i18n.t('shell.tasks.elapsed.seconds', { s });
}

/** `Downloading, 1m 20s` for the current item; the bare stage label when no start time is known. */
export function formatStageWithTime(item: BackgroundTaskItemDto, now: number): string {
  const stage = i18n.t(`shell.tasks.stage.${item.stage}`);
  const startedAt = item.stageStartedAt ? Date.parse(item.stageStartedAt) : Number.NaN;
  if (Number.isNaN(startedAt)) return stage;
  return i18n.t('shell.tasks.stageWithTime', { stage, elapsed: formatElapsed(now - startedAt) });
}
