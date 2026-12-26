import { type ReactNode, type SyntheticEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import {
  api,
  ApiError,
  EmptyServersState,
  moduleQueryKey,
  notifyApiError,
  notifySuccess,
  PageContainer,
  resolveApiErrorMessage,
} from '@aegis/module-api/web';
import { Button, Card, Input, Notice, Skeleton } from '@aegis/ui';

import { createFixtureApi } from './api';

const fixtureApi = createFixtureApi(api);

type PageProps = { serverId: string | null };

type FrameProps = PageProps & { title: string; subtitle: string; children?: ReactNode };

function Frame({ serverId, title, subtitle, children }: FrameProps) {
  const navigate = useNavigate();
  return (
    <PageContainer>
      <div className="space-y-6">
        <div className="border-b border-[var(--color-border)] pb-6">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)] wrap-anywhere">
            {title}
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{subtitle}</p>
        </div>
        {serverId ? (
          children
        ) : (
          <EmptyServersState onAddServer={() => void navigate({ to: '/settings/server' })} />
        )}
      </div>
    </PageContainer>
  );
}

function Items({ serverId }: { serverId: string }) {
  const { t } = useTranslation('fixture');
  const queryClient = useQueryClient();
  const queryKey = moduleQueryKey(serverId, 'fixture', 'items');
  const { data, errorUpdateCount, isFetching, refetch } = useQuery({
    queryKey,
    queryFn: () => fixtureApi.list(),
  });
  const add = useMutation({
    mutationFn: () => fixtureApi.add(),
    onSuccess: ({ count }) => {
      notifySuccess('FIXTURE_ITEM_ADDED', { count });
      return queryClient.invalidateQueries({ queryKey });
    },
    onError: error => notifyApiError(error),
  });
  const fail = useMutation({
    mutationFn: () => fixtureApi.fail(),
    onError: error => notifyApiError(error),
  });

  const [retried, setRetried] = useState(false);

  // Not `isError`: a retry without data leaves the error state and would drop the focused button.
  if (!data && errorUpdateCount > 0) {
    return (
      <Notice
        variant="danger"
        title={t('overview.loadErrorTitle')}
        action={
          <Button
            variant="secondary"
            isLoading={isFetching}
            onClick={() => {
              setRetried(true);
              void refetch();
            }}
          >
            {t('overview.retry')}
          </Button>
        }
      >
        {t('overview.loadErrorText')}
      </Notice>
    );
  }

  return (
    <Card>
      {data ? (
        <div className="space-y-4">
          <p className="text-sm text-[var(--color-text-main)]">
            {data.count === 0 ? t('overview.empty') : t('overview.count', { count: data.count })}
          </p>
          <div className="flex flex-wrap gap-3">
            {/* After a retry, takes the focus of the button that just unmounted. */}
            <Button
              variant="primary"
              autoFocus={retried}
              isLoading={add.isPending}
              onClick={() => add.mutate()}
            >
              {t('overview.add')}
            </Button>
            <Button variant="secondary" isLoading={fail.isPending} onClick={() => fail.mutate()}>
              {t('overview.fail')}
            </Button>
          </div>
        </div>
      ) : (
        <Skeleton aria-label={t('overview.loading')} />
      )}
    </Card>
  );
}

export function OverviewPage({ serverId }: PageProps) {
  const { t } = useTranslation('fixture');
  return (
    <Frame serverId={serverId} title={t('overview.title')} subtitle={t('overview.subtitle')}>
      {serverId && <Items serverId={serverId} />}
    </Frame>
  );
}

function NameForm() {
  const { t } = useTranslation('fixture');
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const save = useMutation({
    mutationFn: (value: string) => fixtureApi.saveName(value),
    onSuccess: saved => notifySuccess('FIXTURE_NAME_SAVED', { name: saved.name }),
    onError: error => {
      if (error instanceof ApiError && error.errorCode === 'FIXTURE_NAME_TAKEN') {
        setNameError(resolveApiErrorMessage(error).description);
        inputRef.current?.focus();
      } else {
        notifyApiError(error);
      }
    },
  });
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!save.isPending) save.mutate(name);
  };

  return (
    <Card>
      <form onSubmit={submit} className="space-y-4">
        <Input
          ref={inputRef}
          label={t('form.name')}
          value={name}
          error={nameError}
          containerClassName="w-full sm:w-72"
          onChange={event => {
            setName(event.target.value);
            setNameError('');
          }}
        />
        <Button type="submit" variant="primary" isLoading={save.isPending}>
          {t('form.save')}
        </Button>
      </form>
    </Card>
  );
}

export function FormPage({ serverId }: PageProps) {
  const { t } = useTranslation('fixture');
  return (
    <Frame serverId={serverId} title={t('form.title')} subtitle={t('form.subtitle')}>
      <NameForm />
    </Frame>
  );
}

export function ExtraPage({ serverId }: PageProps) {
  const { t } = useTranslation('fixture');
  return <Frame serverId={serverId} title={t('extra.title')} subtitle={t('extra.subtitle')} />;
}

export function DetailsPage({ serverId }: PageProps) {
  const { t } = useTranslation('fixture');
  return <Frame serverId={serverId} title={t('details.title')} subtitle={t('details.subtitle')} />;
}
