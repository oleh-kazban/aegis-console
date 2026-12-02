import { type ComponentType, isValidElement, type ReactNode, useId } from 'react';

import { AlertTriangle, CheckCircle2, CircleAlert, Info, type LucideIcon, X } from 'lucide-react';

import { Button } from '../button/Button';
import { useUiMessages } from '../messages';
import { TONE_PARTS, toneClasses } from '../tone/tone.utils';

import { type NoticeProps, type NoticeVariant } from './Notice.types';

const DEFAULT_ICONS: Record<NoticeVariant, LucideIcon> = {
  info: Info,
  warning: AlertTriangle,
  danger: CircleAlert,
  success: CheckCircle2,
};

function resolveIcon(icon: NoticeProps['icon'], DefaultIcon: LucideIcon): ReactNode {
  if (icon === false) {
    return null;
  }
  if (isValidElement(icon)) {
    return icon;
  }
  if (
    typeof icon === 'function' ||
    (typeof icon === 'object' && icon !== null && ('render' in icon || '$$typeof' in icon))
  ) {
    const CustomIcon = icon as ComponentType<{
      className?: string;
      'aria-hidden'?: boolean | 'true' | 'false';
    }>;
    return <CustomIcon aria-hidden={true} className="w-4 h-4 shrink-0" />;
  }
  return <DefaultIcon aria-hidden={true} className="w-4 h-4 shrink-0" />;
}

export function Notice({
  ref,
  id,
  variant: requestedVariant = 'info',
  title,
  children,
  icon,
  action,
  onClose,
  closeLabel,
  titleAs: TitleTag = 'h5',
  className = '',
  role: customRole,
}: NoticeProps) {
  const generatedId = useId();
  const titleId = id ? `${id}-title` : `notice-title-${generatedId}`;
  const messages = useUiMessages();
  // Plain JS callers can still pass a name the type no longer allows.
  const variant: NoticeVariant = requestedVariant in DEFAULT_ICONS ? requestedVariant : 'info';
  const renderedIcon = resolveIcon(icon, DEFAULT_ICONS[variant]);
  const activeRole = customRole ?? (variant === 'danger' ? 'alert' : 'status');

  return (
    <div
      ref={ref}
      id={id}
      role={activeRole}
      aria-labelledby={title ? titleId : undefined}
      className={`relative flex items-start gap-3 p-3.5 rounded-xl border text-xs font-sans transition-colors shadow-xs ${toneClasses(variant)} ${className}`.trim()}
    >
      {renderedIcon && (
        <span className={`shrink-0 mt-0.5 ${TONE_PARTS[variant].text}`}>{renderedIcon}</span>
      )}

      {/* Long unbroken text (paths, URLs in API messages) wraps instead of overflowing. */}
      <div className="flex-1 min-w-0 space-y-1 [overflow-wrap:anywhere]">
        {title && (
          <TitleTag
            id={titleId}
            className="font-semibold text-[var(--color-text-main)] leading-snug"
          >
            {title}
          </TitleTag>
        )}
        {children && (
          <div className="text-[var(--color-text-secondary)] leading-relaxed">{children}</div>
        )}
        {action && <div className="pt-1.5">{action}</div>}
      </div>

      {onClose && (
        <Button
          variant="ghost"
          icon={X}
          onClick={onClose}
          aria-label={closeLabel ?? messages.notice.dismiss}
          className="shrink-0 -mr-2 -mt-2"
        />
      )}
    </div>
  );
}
