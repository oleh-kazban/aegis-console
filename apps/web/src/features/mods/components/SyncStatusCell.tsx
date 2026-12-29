import type { ReactNode } from 'react';

import {
  type BackgroundTaskItemDto,
  MOD_SOURCE_TYPE,
  type ModTaskStage,
  type ServerModDto,
} from '@aegis/api-contracts';
import { Loader, StatusTag, Tag, type TagColor, Tooltip } from '@aegis/ui';
import { findCurrentItem, formatStageWithTime } from '@aegis/web/core/format-elapsed';
import { i18n } from '@aegis/web/core/i18n';

import { formatModTimestamp, getSyncBadgeProps } from '../mods.columns';

const STAGE_TAG_COLOR: Record<ModTaskStage, TagColor> = {
  queued: 'default',
  downloading: 'info',
  linking: 'info',
  keys: 'info',
  done: 'success',
  failed: 'danger',
};

function renderStageTag(item: BackgroundTaskItemDto, now: number): ReactNode {
  const isCurrent = findCurrentItem([item]) !== undefined;
  return (
    <Tag variant="subtle" color={STAGE_TAG_COLOR[item.stage]} title={item.reason}>
      {isCurrent && <Loader size="sm" decorative />}
      {isCurrent ? formatStageWithTime(item, now) : i18n.t(`shell.tasks.stage.${item.stage}`)}
    </Tag>
  );
}

/** One tag, the most urgent state; the other states and the last check are in its tooltip. */
export function SyncStatusCell({
  mod,
  stageItem,
  now,
}: {
  mod: ServerModDto;
  stageItem?: BackgroundTaskItemDto;
  now: number;
}): ReactNode {
  const badge = getSyncBadgeProps(mod.syncStatus);
  const diskIssue =
    mod.installStatus && mod.installStatus !== 'installed' ? mod.installStatus : null;

  // Most urgent first.
  const states: { text: string; tag: ReactNode }[] = [];
  if (stageItem && stageItem.stage !== 'done') {
    states.push({
      text: i18n.t(`shell.tasks.stage.${stageItem.stage}`),
      tag: renderStageTag(stageItem, now),
    });
  }
  if (diskIssue) {
    const text = i18n.t(`mods.diskStatus.${diskIssue}`);
    states.push({
      text,
      tag: (
        <Tag
          variant="subtle"
          color={diskIssue === 'broken_link' ? 'danger' : 'warning'}
          title={
            diskIssue === 'real_folder' ? i18n.t('mods.diskStatus.real_folder_hint') : undefined
          }
        >
          {text}
        </Tag>
      ),
    });
  }
  states.push({ text: badge.label, tag: <StatusTag status={badge.status} label={badge.label} /> });

  const [shown, ...others] = states;
  const details = others.map(state => state.text);
  if (mod.sourceType === MOD_SOURCE_TYPE.WORKSHOP) {
    details.push(
      i18n.t('mods.syncStatus.lastChecked', {
        value: mod.remoteCheckedAt
          ? formatModTimestamp(mod.remoteCheckedAt)
          : i18n.t('mods.syncStatus.neverChecked'),
      }),
    );
  }

  // A fixed width, so the column does not move when the state changes.
  return (
    <div className="w-60">
      {details.length > 0 ? (
        <Tooltip
          content={details.map(detail => (
            <div key={detail}>{detail}</div>
          ))}
        >
          <button type="button" className="max-w-full cursor-default">
            {shown?.tag}
          </button>
        </Tooltip>
      ) : (
        shown?.tag
      )}
    </div>
  );
}
