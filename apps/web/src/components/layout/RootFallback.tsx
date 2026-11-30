import { useEffect } from 'react';

import type { ErrorComponentProps } from '@tanstack/react-router';
import { RefreshCw, RotateCcw, TriangleAlert } from 'lucide-react';

import { ErrorPage } from './ErrorPage';
import { PageContainer } from './PageContainer';

export function RootLoader() {
  return (
    <div
      data-testid="root-loader"
      className="min-h-screen flex items-center justify-center bg-[var(--color-canvas)]"
    >
      <div className="w-8 h-8 rounded-full border-2 border-[var(--color-primary)] border-t-transparent animate-spin" />
    </div>
  );
}

export interface RootErrorFallbackProps extends Partial<ErrorComponentProps> {
  error?: unknown;
  /** 'inline' renders inside the app shell (a route crash); 'screen' takes the whole window. */
  variant?: 'inline' | 'screen';
}

const DEFAULT_ERROR_TEXT = 'An unexpected routing error occurred.';

/** Technical text for support: the error, the route and the time. No request data, no stack. */
function describeError(error: unknown): string {
  const text =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error ?? DEFAULT_ERROR_TEXT);
  return [text, `Route: ${window.location.pathname}`, `Time: ${new Date().toISOString()}`].join(
    '\n',
  );
}

export function RootErrorFallback({ error, reset, variant = 'screen' }: RootErrorFallbackProps) {
  useEffect(() => {
    const previous = document.title;
    document.title = 'Something went wrong · Aegis';
    return () => {
      document.title = previous;
    };
  }, []);

  const reload = {
    label: 'Reload console',
    icon: RefreshCw,
    onClick: () => window.location.reload(),
  };
  const retry = reset ? { label: 'Try again', icon: RotateCcw, onClick: () => reset() } : undefined;

  const page = (
    <ErrorPage
      variant={variant}
      tone="danger"
      icon={TriangleAlert}
      label="ERROR"
      title="Something went wrong"
      description={
        retry
          ? 'The console hit an unexpected problem. Try again, or reload the console.'
          : 'The console hit an unexpected problem. Reload the console to continue.'
      }
      primaryAction={retry ?? reload}
      secondaryAction={retry ? reload : undefined}
      hint="If the problem continues, contact your administrator."
      details={describeError(error)}
    />
  );

  return variant === 'inline' ? <PageContainer>{page}</PageContainer> : page;
}

/** The router's default error component: a crash in one route keeps the app shell. */
export function RouteErrorFallback(props: RootErrorFallbackProps) {
  return <RootErrorFallback {...props} variant="inline" />;
}
