import type { ServerStatus } from '@aegis/api-contracts';
import { Button, Notice } from '@aegis/ui';

export function ModsStatusBanners({
  serverStatus,
  isServerLocked,
  updateAvailableCount,
  isFiltered,
  isCustomSorted,
  onResetSort,
}: {
  serverStatus: ServerStatus;
  isServerLocked: boolean;
  updateAvailableCount: number;
  isFiltered: boolean;
  isCustomSorted: boolean;
  onResetSort: () => void;
}) {
  const showReorderPaused = (isFiltered || isCustomSorted) && !isServerLocked;

  let reorderPausedText = '';
  if (isFiltered && isCustomSorted) {
    reorderPausedText =
      'Load order drag-and-drop and move controls are disabled while search, status filters, or custom sorting are active.';
  } else if (isFiltered) {
    reorderPausedText =
      'Load order drag-and-drop and move controls are disabled while search or status filters are active.';
  } else if (isCustomSorted) {
    reorderPausedText =
      'Load order drag-and-drop and move controls are disabled while custom sorting is active.';
  }

  return (
    <>
      {isServerLocked && (
        <Notice variant="warning" title="Server is Active — Mod Configuration Locked">
          This server is currently <strong className="uppercase">{serverStatus}</strong>. Adding,
          editing, toggling, reordering, and deleting mods are disabled while the process is active.
          You may still check for Steam Workshop updates.
        </Notice>
      )}

      {updateAvailableCount > 0 && (
        <Notice variant="info" title="Workshop Updates Available">
          {updateAvailableCount} update(s) available on Steam Workshop compared to your recorded
          sync timestamps.
        </Notice>
      )}

      {(showReorderPaused || isCustomSorted) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
          {showReorderPaused && <span>{reorderPausedText}</span>}
          {isCustomSorted && (
            <Button variant="text" onClick={onResetSort}>
              Reset to Load Order
            </Button>
          )}
        </div>
      )}
    </>
  );
}
