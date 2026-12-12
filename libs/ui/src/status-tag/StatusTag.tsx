import { Tag } from '../tag/Tag';
import type { TagColor } from '../tag/Tag.types';
import { SEMANTIC_COLOR_MAP } from '../tag/tag.utils';
import { toneDotClass } from '../tone/tone.utils';

import type {
  StatusTagDomainStatus,
  StatusTagIcon,
  StatusTagProps,
  StatusTagSemanticStatus,
  StatusTagShape,
  StatusTagStatus,
  StatusTagVariant,
} from './StatusTag.types';

export type {
  StatusTagDomainStatus,
  StatusTagIcon,
  StatusTagProps,
  StatusTagSemanticStatus,
  StatusTagShape,
  StatusTagStatus,
  StatusTagVariant,
};

const STATUS_COLOR_MAP: Record<StatusTagStatus, TagColor> = {
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  neutral: 'default',
  primary: 'primary',
  online: 'success',
  offline: 'default',
  restarting: 'warning',
  stopped: 'default',
};

const STATUS_DEFAULT_LABELS: Partial<Record<StatusTagStatus, string>> = {
  online: 'Online',
  offline: 'Offline',
  restarting: 'Restarting',
  stopped: 'Stopped',
};

export function StatusTag({
  ref,
  status,
  variant = 'subtle',
  shape = 'rounded',
  label,
  children,
  dot = true,
  ping,
  rightIcon,
  uppercase = false,
  mono = false,
  className = '',
  id,
  role,
  'aria-label': ariaLabel,
}: StatusTagProps) {
  const color = STATUS_COLOR_MAP[status] ?? 'default';
  const dotColorClass = toneDotClass(SEMANTIC_COLOR_MAP[color], variant);
  const shouldPing = ping ?? status === 'restarting';

  return (
    <Tag
      ref={ref}
      id={id}
      role={role}
      aria-label={ariaLabel}
      color={color}
      variant={variant}
      shape={shape}
      uppercase={uppercase}
      mono={mono}
      className={className}
      rightIcon={rightIcon}
      leftIcon={
        dot ? (
          <span
            className="relative flex h-1.5 w-1.5 shrink-0 items-center justify-center"
            aria-hidden="true"
          >
            {shouldPing && (
              <span
                className={`animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full opacity-75 ${dotColorClass}`}
              />
            )}
            <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${dotColorClass}`} />
          </span>
        ) : undefined
      }
    >
      {children ?? label ?? STATUS_DEFAULT_LABELS[status]}
    </Tag>
  );
}
