import { type Toast, toast } from 'react-hot-toast';

import { AlertCircle, AlertTriangle, CheckCircle2, Info, type LucideIcon, X } from 'lucide-react';

import { Button } from '../button/Button';
import { useUiMessages } from '../messages';
import { TONE_PARTS } from '../tone/tone.utils';

export type ToastType = 'success' | 'danger' | 'info' | 'warning';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface CustomToastProps {
  t: Toast;
  title: string;
  description?: string;
  type?: ToastType;
  className?: string;
  /** One follow-up action; choosing it also dismisses the toast. */
  action?: ToastAction;
}

const TOAST_ICONS: Record<ToastType, LucideIcon> = {
  success: CheckCircle2,
  danger: AlertCircle,
  warning: AlertTriangle,
  info: Info,
};

function ToastIcon({ type }: { type: ToastType }) {
  const IconComponent = TOAST_ICONS[type];

  return (
    <div className={`shrink-0 pt-0.5 ${TONE_PARTS[type].text}`}>
      <IconComponent className="h-5 w-5" />
    </div>
  );
}

export function CustomToast({
  t,
  title,
  description,
  type: requestedType = 'info',
  className = '',
  action,
}: CustomToastProps) {
  const messages = useUiMessages();
  // Plain JS callers can still pass a name the type no longer allows.
  const type: ToastType = requestedType in TOAST_ICONS ? requestedType : 'info';
  const isDanger = type === 'danger';

  return (
    <div
      role={isDanger ? 'alert' : 'status'}
      aria-live={isDanger ? 'assertive' : 'polite'}
      className={`${
        t.visible ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'
      } pointer-events-auto w-full max-w-sm transform overflow-hidden rounded-2xl border ${
        TONE_PARTS[type].border
        // eslint-disable-next-line aegis/no-arbitrary-value -- transition property list, no token form
      } bg-[var(--color-surface)] text-[var(--color-text-main)] shadow-[var(--shadow-card)] transition-[transform,opacity] duration-200 ${className}`.trim()}
    >
      <div className={`flex w-full items-start gap-3 p-3.5 ${TONE_PARTS[type].bg}`}>
        <ToastIcon type={type} />
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p className="text-xs font-semibold leading-tight text-[var(--color-text-main)]">
            {title}
          </p>
          {description && (
            <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-[var(--color-text-secondary)]">
              {description}
            </p>
          )}
          {action && (
            <Button
              variant="text"
              className="mt-2"
              onClick={() => {
                toast.dismiss(t.id);
                action.onClick();
              }}
            >
              {action.label}
            </Button>
          )}
        </div>
        <Button
          variant="ghost"
          icon={X}
          aria-label={messages.toast.dismiss}
          onClick={() => toast.dismiss(t.id)}
          className="h-6! w-6! min-h-6 min-w-6 shrink-0"
        />
      </div>
    </div>
  );
}
