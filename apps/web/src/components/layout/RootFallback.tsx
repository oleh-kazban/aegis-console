import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import type { ErrorComponentProps } from '@tanstack/react-router';
import { RefreshCw, RotateCcw, TriangleAlert } from 'lucide-react';

import { Loader } from '@aegis/ui';
import { i18n } from '@aegis/web/core';

import { EDITION } from '../../core/edition';

import { ErrorPage } from './ErrorPage';
import { PageContainer } from './PageContainer';

export function RootLoader() {
  return (
    <div
      data-testid="root-loader"
      className="min-h-screen flex items-center justify-center bg-[var(--color-canvas)]"
    >
      <Loader size="lg" className="text-[var(--color-primary)]" />
    </div>
  );
}

export interface RootErrorFallbackProps extends Partial<ErrorComponentProps> {
  error?: unknown;
  /** 'inline' renders inside the app shell (a route crash); 'screen' takes the whole window. */
  variant?: 'inline' | 'screen';
}

/** Technical text for support: the error, the route and the time. No request data, no stack. */
function describeError(error: unknown): string {
  const text =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error ?? i18n.t('shell.crash.unknownError'));
  return [
    text,
    i18n.t('shell.crash.route', { path: window.location.pathname }),
    i18n.t('shell.crash.time', { time: new Date().toISOString() }),
  ].join('\n');
}

export function RootErrorFallback({ error, reset, variant = 'screen' }: RootErrorFallbackProps) {
  const { t } = useTranslation();
  const documentTitle = t('shell.crash.documentTitle', { edition: EDITION });
  useEffect(() => {
    const previous = document.title;
    document.title = documentTitle;
    return () => {
      document.title = previous;
    };
  }, [documentTitle]);

  const reload = {
    label: t('shell.crash.reload'),
    icon: RefreshCw,
    onClick: () => window.location.reload(),
  };
  const retry = reset
    ? { label: t('shell.crash.retry'), icon: RotateCcw, onClick: () => reset() }
    : undefined;

  const page = (
    <ErrorPage
      variant={variant}
      tone="danger"
      icon={TriangleAlert}
      label={t('shell.crash.label')}
      title={t('shell.crash.title')}
      description={retry ? t('shell.crash.descriptionRetry') : t('shell.crash.descriptionReload')}
      primaryAction={retry ?? reload}
      secondaryAction={retry ? reload : undefined}
      hint={t('shell.crash.hint')}
      details={describeError(error)}
    />
  );

  return variant === 'inline' ? <PageContainer>{page}</PageContainer> : page;
}

/** The router's default error component: a crash in one route keeps the app shell. */
export function RouteErrorFallback(props: RootErrorFallbackProps) {
  return <RootErrorFallback {...props} variant="inline" />;
}
