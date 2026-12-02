export type Tone = 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

export type ToneVariant = 'subtle' | 'solid' | 'outline';

export type ToneShape = 'rounded' | 'pill';

interface ToneParts {
  border: string;
  bg: string;
  text: string;
  dot: string;
  solid: string;
  outline: string;
}

/** One entry per tone: the single place that names the semantic color tokens. */
export const TONE_PARTS: Record<Tone, ToneParts> = {
  default: {
    border: 'border-[var(--color-border)]',
    bg: 'bg-[var(--color-surface-subtle)]',
    text: 'text-[var(--color-text-secondary)]',
    dot: 'bg-[var(--color-text-muted)]',
    solid:
      'bg-[var(--color-surface-hover)] text-[var(--color-text-main)] border-[var(--color-border)] shadow-xs',
    outline: 'border-[var(--color-border)] bg-transparent text-[var(--color-text-secondary)]',
  },
  primary: {
    border: 'border-[var(--color-primary-border)]',
    bg: 'bg-[var(--color-primary-light)]',
    text: 'text-[var(--color-primary)]',
    dot: 'bg-[var(--color-primary)]',
    solid: 'bg-[var(--color-primary)] text-[var(--color-primary-fg)] border-transparent shadow-xs',
    outline: 'border-[var(--color-primary)] bg-transparent text-[var(--color-primary)]',
  },
  success: {
    border: 'border-[var(--color-status-success-border)]',
    bg: 'bg-[var(--color-status-success-light)]',
    text: 'text-[var(--color-status-success)]',
    dot: 'bg-[var(--color-status-success)]',
    solid:
      'bg-[var(--color-status-success)] text-[var(--color-status-success-fg)] border-transparent shadow-xs',
    outline:
      'border-[var(--color-status-success)] bg-transparent text-[var(--color-status-success)]',
  },
  warning: {
    border: 'border-[var(--color-status-warning-border)]',
    bg: 'bg-[var(--color-status-warning-light)]',
    text: 'text-[var(--color-status-warning)]',
    dot: 'bg-[var(--color-status-warning)]',
    solid:
      'bg-[var(--color-status-warning)] text-[var(--color-status-warning-fg)] border-transparent shadow-xs',
    outline:
      'border-[var(--color-status-warning)] bg-transparent text-[var(--color-status-warning)]',
  },
  danger: {
    border: 'border-[var(--color-status-danger-border)]',
    bg: 'bg-[var(--color-status-danger-light)]',
    text: 'text-[var(--color-status-danger)]',
    dot: 'bg-[var(--color-status-danger)]',
    solid:
      'bg-[var(--color-status-danger)] text-[var(--color-status-danger-fg)] border-transparent shadow-xs',
    outline: 'border-[var(--color-status-danger)] bg-transparent text-[var(--color-status-danger)]',
  },
  info: {
    border: 'border-[var(--color-status-info-border)]',
    bg: 'bg-[var(--color-status-info-light)]',
    text: 'text-[var(--color-status-info)]',
    dot: 'bg-[var(--color-status-info)]',
    solid:
      'bg-[var(--color-status-info)] text-[var(--color-status-info-fg)] border-transparent shadow-xs',
    outline: 'border-[var(--color-status-info)] bg-transparent text-[var(--color-status-info)]',
  },
};

export const TONE_SHAPE_CLASSES: Record<ToneShape, string> = {
  rounded: 'rounded-md',
  pill: 'rounded-full',
};

export function toneClasses(tone: Tone, variant: ToneVariant = 'subtle'): string {
  const parts = TONE_PARTS[tone];
  if (variant === 'solid') return parts.solid;
  if (variant === 'outline') return parts.outline;
  return `${parts.border} ${parts.bg} ${parts.text}`;
}

export function toneDotClass(tone: Tone, variant: ToneVariant = 'subtle'): string {
  return variant === 'solid' ? 'bg-current' : TONE_PARTS[tone].dot;
}
