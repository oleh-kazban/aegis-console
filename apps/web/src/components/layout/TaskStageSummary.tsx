import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  type BackgroundTaskDto,
  type BackgroundTaskItemDto,
  MOD_TASK_STAGES,
  type ModTaskStage,
} from '@aegis/api-contracts';
import { Button, Tag, type TagColor } from '@aegis/ui';
import { findCurrentItem, formatStageWithTime } from '@aegis/web/core';

const COLLAPSE_THRESHOLD = 8;
const MAX_ROWS = 50;
const STAGE_COLORS: Record<ModTaskStage, TagColor> = {
  queued: 'default',
  downloading: 'info',
  linking: 'info',
  keys: 'info',
  done: 'success',
  failed: 'danger',
};
/** List order: active work first, then failures, queue, finished. */
const ROW_ORDER: Record<ModTaskStage, number> = {
  downloading: 0,
  linking: 0,
  keys: 0,
  failed: 1,
  queued: 2,
  done: 3,
};

function StageChips({ items }: { items: readonly BackgroundTaskItemDto[] }) {
  const { t } = useTranslation();
  const done = items.filter(item => item.stage === 'done').length;
  return (
    <ul
      className="flex flex-wrap gap-1"
      aria-label={t('shell.tasks.modsInstalled', { done, total: items.length })}
    >
      {MOD_TASK_STAGES.map(stage => {
        const count = items.filter(item => item.stage === stage).length;
        if (count === 0) return null;
        return (
          <li key={stage}>
            <Tag variant="subtle" color={STAGE_COLORS[stage]}>
              {t(`shell.tasks.stage.${stage}`)} {count}
            </Tag>
          </li>
        );
      })}
    </ul>
  );
}

function ModRow({
  item,
  now,
  isCurrent,
}: {
  item: BackgroundTaskItemDto;
  now: number;
  isCurrent: boolean;
}) {
  const { t } = useTranslation();
  const stageText = isCurrent
    ? formatStageWithTime(item, now)
    : t(`shell.tasks.stage.${item.stage}`);
  return (
    <li
      className="flex items-center justify-between gap-2 text-xs"
      title={item.stage === 'failed' ? item.reason : undefined}
    >
      <span className="truncate text-[var(--color-text-main)]">{item.name}</span>
      <span className="shrink-0 tabular-nums text-[var(--color-text-secondary)]">{stageText}</span>
    </li>
  );
}

function ModList({ items, now }: { items: readonly BackgroundTaskItemDto[]; now: number }) {
  const { t } = useTranslation();
  const [showFinished, setShowFinished] = useState(false);
  const current = findCurrentItem(items);
  const hasDone = items.some(item => item.stage === 'done');
  const rows = items
    .filter(item => showFinished || item.stage !== 'done')
    .sort((a, b) => ROW_ORDER[a.stage] - ROW_ORDER[b.stage]);
  return (
    <div className="space-y-1">
      {hasDone && (
        <Button
          type="button"
          variant="text"
          aria-pressed={showFinished}
          onClick={() => setShowFinished(prev => !prev)}
        >
          {t('shell.tasks.showFinished')}
        </Button>
      )}
      <ul className="max-h-56 space-y-1 overflow-y-auto">
        {rows.slice(0, MAX_ROWS).map(item => (
          <ModRow key={item.modId} item={item} now={now} isCurrent={item === current} />
        ))}
        {rows.length > MAX_ROWS && (
          <li className="text-xs text-[var(--color-text-muted)]">
            {t('shell.tasks.andMore', { count: rows.length - MAX_ROWS })}
          </li>
        )}
      </ul>
    </div>
  );
}

function CollapsibleModList({
  items,
  now,
}: {
  items: readonly BackgroundTaskItemDto[];
  now: number;
}) {
  const { t } = useTranslation();
  const listId = useId();
  const [expanded, setExpanded] = useState(items.length <= COLLAPSE_THRESHOLD);
  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="text"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded(prev => !prev)}
      >
        {expanded ? t('shell.tasks.hideMods') : t('shell.tasks.showMods', { count: items.length })}
      </Button>
      <div id={listId} hidden={!expanded}>
        {expanded && <ModList items={items} now={now} />}
      </div>
    </div>
  );
}

/** Stage chips with counts and, optionally, the per-mod list; renders nothing for payloads without items. */
export function TaskStageSummary({
  task,
  now,
  withList = false,
}: {
  task: BackgroundTaskDto;
  now: number;
  withList?: boolean;
}) {
  const items = task.progress.items;
  if (!items || items.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <StageChips items={items} />
      {withList && <CollapsibleModList items={items} now={now} />}
    </div>
  );
}
