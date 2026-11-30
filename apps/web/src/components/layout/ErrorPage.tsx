import { useEffect, useRef, useState } from 'react';

import { Check, ChevronRight, Copy, type LucideIcon } from 'lucide-react';

import { Button } from '@aegis/ui';

import { BackgroundMark } from './BackgroundMark';

export interface ErrorPageAction {
  label: string;
  onClick: () => void;
  icon?: LucideIcon;
}

export interface ErrorPageProps {
  label: string;
  title: string;
  description: string;
  icon: LucideIcon;
  primaryAction?: ErrorPageAction;
  secondaryAction?: ErrorPageAction;
  hint?: string;
  /** Raw technical text, shown only when the user opens "Technical details". */
  details?: string;
  /** 'inline' sits in the page content area; 'screen' takes the whole window (no shell). */
  variant?: 'inline' | 'screen';
  tone?: 'primary' | 'danger';
}

const COPY_BUTTON_LABEL = { idle: 'Copy', done: 'Copied', failed: 'Could not copy' } as const;
const COPY_STATUS_TEXT = {
  idle: '',
  done: 'Details copied',
  failed: 'Could not copy the details',
} as const;

function TechnicalDetails({ text }: { text: string }) {
  const [copy, setCopy] = useState<keyof typeof COPY_BUTTON_LABEL>('idle');
  const onCopy = () => {
    // navigator.clipboard is missing outside a secure context (plain HTTP on a LAN address).
    const write = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'));
    write.then(
      () => setCopy('done'),
      () => setCopy('failed'),
    );
  };
  return (
    <details className="group">
      <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-1 rounded-lg text-xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-main)] [@media(pointer:coarse)]:min-h-11 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none"
          aria-hidden="true"
        />
        Technical details
      </summary>
      <div className="mt-2 space-y-2">
        <pre
          tabIndex={0}
          aria-label="Technical details text"
          className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 font-mono text-xs leading-relaxed text-[var(--color-text-secondary)] select-text"
        >
          {text}
        </pre>
        <Button
          variant="secondary"
          leftIcon={copy === 'done' ? Check : Copy}
          onClick={onCopy}
          className="[@media(pointer:coarse)]:min-h-11"
        >
          {COPY_BUTTON_LABEL[copy]}
        </Button>
        <span className="sr-only" role="status">
          {COPY_STATUS_TEXT[copy]}
        </span>
      </div>
    </details>
  );
}

function Actions({
  primaryAction,
  secondaryAction,
}: Pick<ErrorPageProps, 'primaryAction' | 'secondaryAction'>) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      {primaryAction && (
        <Button
          variant="primary"
          leftIcon={primaryAction.icon}
          onClick={primaryAction.onClick}
          className="w-full sm:w-auto [@media(pointer:coarse)]:min-h-11"
        >
          {primaryAction.label}
        </Button>
      )}
      {secondaryAction && (
        <Button
          variant="secondary"
          leftIcon={secondaryAction.icon}
          onClick={secondaryAction.onClick}
          className="w-full sm:w-auto [@media(pointer:coarse)]:min-h-11"
        >
          {secondaryAction.label}
        </Button>
      )}
    </div>
  );
}

export function ErrorPage({
  label,
  title,
  description,
  icon: Icon,
  primaryAction,
  secondaryAction,
  hint,
  details,
  variant = 'inline',
  tone = 'primary',
}: ErrorPageProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const body = (
    <div className="space-y-5">
      <div className="space-y-2">
        <p
          className={`flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] ${tone === 'danger' ? 'text-[var(--color-danger)]' : 'text-[var(--color-primary)]'}`}
        >
          <Icon className="size-3.5" aria-hidden="true" />
          {label}
        </p>
        <h1
          id="error-page-title"
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight text-[var(--color-text-main)] outline-none"
        >
          {title}
        </h1>
        <p className="max-w-md text-sm leading-relaxed text-[var(--color-text-muted)]">
          {description}
        </p>
      </div>
      <Actions primaryAction={primaryAction} secondaryAction={secondaryAction} />
      {hint && <p className="text-xs text-[var(--color-text-muted)]">{hint}</p>}
      {details && <TechnicalDetails text={details} />}
    </div>
  );

  const content = (
    <section
      aria-labelledby="error-page-title"
      className={`flex h-full items-center py-8 ${variant === 'screen' ? 'min-h-dvh' : 'min-h-[50vh]'}`}
    >
      <div className="w-full max-w-xl">{body}</div>
    </section>
  );

  if (variant === 'screen') {
    return (
      <main className="isolate min-h-dvh bg-[var(--color-canvas)] px-4 sm:px-6 lg:px-8">
        <BackgroundMark />
        {content}
      </main>
    );
  }
  return content;
}
