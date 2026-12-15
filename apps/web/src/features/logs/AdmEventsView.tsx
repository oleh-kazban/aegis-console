import { type SubmitEvent, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Search, UserRound, X } from 'lucide-react';

import type { AdmEventType, ServerAdmEventDto } from '@aegis/api-contracts';
import { Button, formatFileSize, Input, Notice, Skeleton, Tag, type TagColor } from '@aegis/ui';
import { serverQueries } from '@aegis/web/core';

export interface AdmEventsViewProps {
  serverId: string;
  file: string | undefined;
}

type AdmGroupKey = 'combat' | 'sessions' | 'building' | 'chat' | 'position';

const GROUP_TYPES: Record<AdmGroupKey, readonly AdmEventType[]> = {
  combat: ['kill', 'hit', 'suicide', 'died'],
  sessions: ['connect', 'disconnect'],
  building: ['build', 'dismantle', 'place'],
  chat: ['chat'],
  position: ['position'],
};

const GROUP_ORDER: readonly AdmGroupKey[] = ['combat', 'sessions', 'building', 'chat', 'position'];

const DEFAULT_GROUPS: ReadonlySet<AdmGroupKey> = new Set([
  'combat',
  'sessions',
  'building',
  'chat',
]);

function getEventTagColor(type: AdmEventType): TagColor {
  if (type === 'kill' || type === 'suicide' || type === 'died') return 'danger';
  if (type === 'hit' || type === 'dismantle') return 'warning';
  if (type === 'connect' || type === 'build' || type === 'place') return 'success';
  return 'default';
}

function formatEventDetails(event: ServerAdmEventDto): string {
  const parts: string[] = [];
  if (event.otherPlayer) {
    parts.push(event.otherPlayer.name);
  } else if (event.subject) {
    parts.push(event.subject);
  }
  if (event.weapon) parts.push(event.weapon);
  if (event.zone) parts.push(event.zone);
  if (event.damage !== null) parts.push(`${event.damage} dmg`);
  if (event.distance !== null) parts.push(`${event.distance} m`);
  if (event.message) parts.push(event.message);
  if (parts.length === 0 && event.player.coords) {
    const { x, y, z } = event.player.coords;
    parts.push(`<${x}, ${y}, ${z}>`);
  }
  return parts.join(' · ');
}

export function AdmEventsView({ serverId, file }: AdmEventsViewProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [selectedGroups, setSelectedGroups] = useState<ReadonlySet<AdmGroupKey>>(DEFAULT_GROUPS);
  const [draftPlayer, setDraftPlayer] = useState('');
  const [submittedPlayer, setSubmittedPlayer] = useState('');

  const typesParam = useMemo(() => {
    const types: AdmEventType[] = [];
    for (const group of GROUP_ORDER) {
      if (selectedGroups.has(group)) {
        types.push(...GROUP_TYPES[group]);
      }
    }
    return types.join(',');
  }, [selectedGroups]);

  const queryParams = useMemo(
    () => ({
      file,
      types: typesParam || undefined,
      player: submittedPlayer || undefined,
    }),
    [file, typesParam, submittedPlayer],
  );

  const eventsQuery = useQuery(
    serverQueries.admEvents(serverId, queryParams, {
      enabled: Boolean(file) && selectedGroups.size > 0,
    }),
  );

  const toggleGroup = (group: AdmGroupKey) => {
    setSelectedGroups(prev => {
      const next = new Set(prev);
      if (next.has(group)) {
        next.delete(group);
      } else {
        next.add(group);
      }
      return next;
    });
  };

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmittedPlayer(draftPlayer.trim());
  };

  const handleOpenPlayers = () => {
    void navigate({ to: '/players', search: { serverId } });
  };

  const events = eventsQuery.data?.events ?? [];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {GROUP_ORDER.map(group => {
            const active = selectedGroups.has(group);
            return (
              <Button
                key={group}
                type="button"
                variant={active ? 'primary' : 'secondary'}
                aria-pressed={active}
                onClick={() => toggleGroup(group)}
              >
                {t(`logs.admEvents.groups.${group}`)}
              </Button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="flex min-w-60 items-center gap-1.5">
          <div className="flex-1">
            <Input
              aria-label={t('logs.admEvents.playerPlaceholder')}
              placeholder={t('logs.admEvents.playerPlaceholder')}
              value={draftPlayer}
              onChange={event => setDraftPlayer(event.target.value)}
              leftIcon={Search}
            />
          </div>
          <Button type="submit" variant="primary">
            {t('logs.admEvents.applyFilter')}
          </Button>
          {submittedPlayer.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              leftIcon={X}
              onClick={() => {
                setDraftPlayer('');
                setSubmittedPlayer('');
              }}
            >
              {t('logs.admEvents.clearFilter')}
            </Button>
          )}
        </form>
      </div>

      {eventsQuery.isError && (
        <Notice variant="danger" title={t('logs.admEvents.errorTitle')}>
          {t('logs.admEvents.errorDescription')}
        </Notice>
      )}

      {eventsQuery.data && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
          <span>{t('logs.admEvents.count', { count: events.length })}</span>
          <span>{'·'}</span>
          <span>
            {t('logs.search.scanned', { size: formatFileSize(eventsQuery.data.scannedBytes) })}
          </span>
          {eventsQuery.data.truncated && (
            <>
              <span>{'·'}</span>
              <span className="text-[var(--color-status-warning)]">
                {t('logs.admEvents.truncated', { count: events.length })}
              </span>
            </>
          )}
        </div>
      )}

      {eventsQuery.isLoading ? (
        <Skeleton className="h-96 w-full rounded-xl" />
      ) : (
        <div className="max-h-144 overflow-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
          {events.length === 0 ? (
            <p className="p-4 text-sm text-[var(--color-text-muted)]">
              {t('logs.admEvents.empty')}
            </p>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 border-b border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]">
                <tr>
                  <th className="px-3 py-2 font-medium">{t('logs.admEvents.columns.time')}</th>
                  <th className="px-3 py-2 font-medium">{t('logs.admEvents.columns.type')}</th>
                  <th className="px-3 py-2 font-medium">{t('logs.admEvents.columns.player')}</th>
                  <th className="px-3 py-2 font-medium">{t('logs.admEvents.columns.details')}</th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t('logs.admEvents.columns.line')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {events.map(event => (
                  <tr key={event.lineNumber} className="hover:bg-[var(--color-surface-hover)]">
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[var(--color-text-muted)]">
                      {event.timestamp ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <Tag color={getEventTagColor(event.type)}>
                        {t(`logs.admEvents.types.${event.type}`)}
                      </Tag>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <button
                        type="button"
                        onClick={handleOpenPlayers}
                        title={t('logs.admEvents.openPlayers')}
                        className="inline-flex items-center gap-1 font-medium text-[var(--color-primary)] hover:underline"
                      >
                        <UserRound className="h-3.5 w-3.5" />
                        <span>{event.player.name}</span>
                      </button>
                    </td>
                    <td className="max-w-xl truncate px-3 py-2 font-mono text-[var(--color-text-main)]">
                      {formatEventDetails(event) || '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-[var(--color-text-muted)]">
                      {event.lineNumber}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
