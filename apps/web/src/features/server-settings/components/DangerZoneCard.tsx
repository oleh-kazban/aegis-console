import { AlertTriangle, Trash2 } from 'lucide-react';

import { Button } from '@aegis/ui';

interface DangerZoneCardProps {
  isServerLocked: boolean;
  isDeleteDisabled: boolean;
  onDelete: () => void;
}

export function DangerZoneCard({
  isServerLocked,
  isDeleteDisabled,
  onDelete,
}: DangerZoneCardProps) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--color-status-danger-border)] bg-[var(--color-status-danger-light)]/20 p-6 space-y-4">
      <div className="flex items-center gap-3 text-[var(--color-status-danger)]">
        <AlertTriangle className="w-5 h-5 shrink-0" />
        <h2 className="text-base font-semibold">Danger Zone</h2>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-text-main)]">
            Delete Server Instance
          </h3>
          <p className="text-xs text-[var(--color-text-muted)]">
            Permanently deregistrates this server from DSM console. Game files and missions on disk
            remain intact.
          </p>
          {isServerLocked && (
            <p className="mt-1 text-xs text-[var(--color-status-danger)] font-medium">
              Server must be stopped before deletion.
            </p>
          )}
        </div>
        <Button
          variant="primary"
          destructive
          leftIcon={Trash2}
          disabled={isDeleteDisabled}
          onClick={onDelete}
        >
          Delete server
        </Button>
      </div>
    </div>
  );
}
