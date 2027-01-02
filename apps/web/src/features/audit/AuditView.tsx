import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import type { TFunction } from 'i18next';

import {
  AUDIT_ACTIONS,
  AUDIT_PAGE_SIZE,
  type AuditAction,
  type AuditEntryDto,
  SERVER_AUTO_START_REASON_VALUES,
  type ServerAutoStartReason,
} from '@aegis/api-contracts';
import {
  Button,
  Notice,
  Pagination,
  Select,
  type SelectOption,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
  Toggle,
} from '@aegis/ui';
import { PageContainer } from '@aegis/web/components';
import { serverQueries } from '@aegis/web/core';

import { auditQueries } from './audit.queries';

const COLUMNS = 5;
const ALL = 'all';

// Pairs, not an object: a key named after a password reads as a hard-coded one to the linter.
const FAILURE_KEYS = new Map([
  ['wrong_password', 'audit.failure.credentials'],
  ['unknown_user', 'audit.failure.credentials'],
  ['disabled', 'audit.failure.disabled'],
  ['too_many_attempts', 'audit.failure.throttled'],
] as const) as ReadonlyMap<
  string,
  'audit.failure.credentials' | 'audit.failure.disabled' | 'audit.failure.throttled'
>;

const isKnownAction = (action: string): action is AuditAction =>
  (AUDIT_ACTIONS as readonly string[]).includes(action);

const isAutoStartReason = (reason: string): reason is ServerAutoStartReason =>
  (SERVER_AUTO_START_REASON_VALUES as readonly string[]).includes(reason);

function renderOption(option: SelectOption) {
  return <span className="min-w-0 flex-1 wrap-anywhere">{option.label}</span>;
}

function NoValue() {
  const { t } = useTranslation();
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t('audit.none')}</span>
    </>
  );
}

/** A stored reason code in the operator's language; other text as it is. */
function reasonText(action: string, reason: string, t: TFunction): string {
  const failureKey = action === 'signInFailed' ? FAILURE_KEYS.get(reason) : undefined;
  if (failureKey) return t(failureKey);
  const automatic = action === 'serverAutoStartFailed' || action === 'serverAutoRestartGaveUp';
  return automatic && isAutoStartReason(reason) ? t(`serverAutoStart.reason.${reason}`) : reason;
}

/** The lines under Target, in a fixed order, only for values the record holds. */
function useDetailLines(entry: AuditEntryDto, time: (iso: string) => string): string[] {
  const { t } = useTranslation();
  const { count, removedCount, delaySec, durationMinutes, reason, message } = entry.details ?? {};

  const details: string[] = [];
  if (count !== undefined) details.push(t('audit.detail.items', { count }));
  if (removedCount !== undefined) {
    details.push(t('audit.detail.removed', { count: removedCount }));
  }
  if (delaySec !== undefined) {
    details.push(
      delaySec % 60 === 0
        ? t('audit.detail.delayMinutes', { count: delaySec / 60 })
        : t('audit.detail.delaySeconds', { count: delaySec }),
    );
  }
  if (durationMinutes !== undefined) {
    details.push(
      durationMinutes === 0
        ? t('audit.detail.durationPermanent')
        : t('audit.detail.durationMinutes', { count: durationMinutes }),
    );
  }
  if (reason) {
    details.push(t('audit.detail.reason', { reason: reasonText(entry.action, reason, t) }));
  }
  if (message) details.push(t('audit.detail.message', { message }));
  if (entry.clientAddress) {
    details.push(t('audit.detail.address', { address: entry.clientAddress }));
  }
  if (entry.attempts > 1) {
    details.push(t('audit.detail.attempts', { count: entry.attempts, time: time(entry.firstAt) }));
  }
  return details;
}

function AuditRow({ entry }: { entry: AuditEntryDto }) {
  const { t, i18n } = useTranslation();
  const time = (iso: string) => new Date(iso).toLocaleString(i18n.language);
  const failedSignIn = entry.action === 'signInFailed';
  const details = useDetailLines(entry, time);

  const operator = {
    user: entry.actor,
    system: t('audit.system'),
    none: <span className="text-[var(--color-text-muted)]">{t('audit.notSignedIn')}</span>,
  }[entry.actorType];
  const action = isKnownAction(entry.action) ? t(`audit.actions.${entry.action}`) : entry.action;
  const target = entry.target ?? (failedSignIn ? t('audit.unknownAccount') : <NoValue />);

  return (
    <TableRow>
      <TableCell className="tabular-nums">{time(entry.at)}</TableCell>
      <TableCell>
        <span className="block wrap-anywhere min-w-24 max-w-48">{operator}</span>
      </TableCell>
      <TableCell>
        <span className="block min-w-24">
          {failedSignIn ? (
            <Tag variant="subtle" color="warning">
              {action}
            </Tag>
          ) : (
            action
          )}
        </span>
      </TableCell>
      <TableCell>
        <span className="block wrap-anywhere min-w-24 max-w-48">
          {entry.serverName ?? <NoValue />}
        </span>
      </TableCell>
      <TableCell>
        <span className="block wrap-anywhere min-w-32 max-w-80">
          {target}
          {details.map(line => (
            <span key={line} className="block text-xs text-[var(--color-text-muted)]">
              {line}
            </span>
          ))}
        </span>
      </TableCell>
    </TableRow>
  );
}

export function AuditView() {
  const { t } = useTranslation();
  const operatorRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const [page, setPage] = useState(1);
  const [actor, setActor] = useState(ALL);
  const [serverId, setServerId] = useState(ALL);
  const [showFailed, setShowFailed] = useState(true);
  const filtered = actor !== ALL || serverId !== ALL || !showFailed;

  const list = useQuery(
    auditQueries.list({
      page,
      actor: actor === ALL ? undefined : actor,
      serverId: serverId === ALL ? undefined : serverId,
      failedSignIns: showFailed ? 'true' : 'false',
    }),
  );
  const filters = useQuery(auditQueries.filters());
  const servers = useQuery(serverQueries.list());

  const total = list.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  // Records can be purged while a later page is open.
  if (list.data && !list.isPlaceholderData && page > totalPages) setPage(totalPages);

  const operatorOptions = [
    { value: ALL, label: t('audit.filters.allOperators') },
    { value: 'system', label: t('audit.system') },
    ...(filters.data?.operators ?? []).map(name => ({ value: `user:${name}`, label: name })),
  ];
  const serverOptions = [
    { value: ALL, label: t('audit.filters.allServers') },
    ...(filters.data?.servers ?? []).map(({ id, name }) => ({
      value: id,
      label:
        servers.data && !servers.data.some(server => server.id === id)
          ? t('audit.filters.deletedServer', { name })
          : name,
    })),
  ];

  const change = <T,>(set: (value: T) => void, value: T) => {
    set(value);
    setPage(1);
  };
  const clear = () => {
    setActor(ALL);
    setServerId(ALL);
    setShowFailed(true);
    setPage(1);
    operatorRef.current?.focus();
  };
  const clearButton = (
    <Button variant="secondary" onClick={clear}>
      {t('audit.filters.clear')}
    </Button>
  );
  const noResults = !list.isLoading && list.data?.entries.length === 0;

  return (
    <PageContainer>
      <div className="space-y-6">
        <div>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-bold tracking-tight text-[var(--color-text-main)] focus-visible:focus-ring"
          >
            {t('audit.view.title')}
          </h1>
          <p className="text-sm text-[var(--color-text-muted)] mt-1">{t('audit.view.subtitle')}</p>
        </div>

        <div className="flex flex-col md:flex-row md:flex-wrap items-stretch md:items-end gap-3">
          <Select
            ref={operatorRef}
            label={t('audit.filters.operator')}
            containerClassName="md:w-60"
            options={operatorOptions}
            value={actor}
            disabled={!filters.data}
            renderOption={renderOption}
            onChange={value => change(setActor, value ?? ALL)}
          />
          <Select
            label={t('audit.filters.server')}
            containerClassName="md:w-60"
            options={serverOptions}
            value={serverId}
            disabled={!filters.data}
            renderOption={renderOption}
            onChange={value => change(setServerId, value ?? ALL)}
          />
          <div className="h-9 flex items-center">
            <Toggle
              label={t('audit.filters.showFailed')}
              labelPosition="right"
              checked={showFailed}
              onChange={event => change(setShowFailed, event.target.checked)}
            />
          </div>
          {filtered && !(noResults && !list.isError) && clearButton}
        </div>

        {(list.isError || filters.isError) && (
          <Notice variant="danger" title={t('audit.loadFailed')}>
            <Button
              variant="secondary"
              onClick={() => {
                // The notice, and this button with it, unmounts during the refetch.
                headingRef.current?.focus();
                void list.refetch();
                void filters.refetch();
              }}
            >
              {t('audit.retry')}
            </Button>
          </Notice>
        )}

        {!list.isError && (
          <>
            <Table
              density="compact"
              className="max-sm:[&_td]:px-2 max-sm:[&_th]:px-2"
              aria-label={t('audit.view.title')}
            >
              <TableHeader>
                <TableRow>
                  <TableHead>{t('audit.columns.time')}</TableHead>
                  <TableHead>{t('audit.columns.operator')}</TableHead>
                  <TableHead>{t('audit.columns.action')}</TableHead>
                  <TableHead>{t('audit.columns.server')}</TableHead>
                  <TableHead>{t('audit.columns.target')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody isLoading={list.isLoading} loadingRows={5} loadingColumns={COLUMNS}>
                {list.data?.entries.map(entry => (
                  <AuditRow key={entry.id} entry={entry} />
                ))}
                {noResults && (
                  <TableEmpty
                    colSpan={COLUMNS}
                    title={filtered ? t('audit.noMatch.title') : t('audit.empty.title')}
                    description={
                      filtered ? t('audit.noMatch.description') : t('audit.empty.description')
                    }
                    action={filtered ? clearButton : undefined}
                  />
                )}
              </TableBody>
            </Table>
            {total > 0 && (
              <Pagination
                page={page}
                totalPages={totalPages}
                totalItems={total}
                pageSize={AUDIT_PAGE_SIZE}
                siblingCount={0}
                disabled={list.isPlaceholderData}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </div>
    </PageContainer>
  );
}
