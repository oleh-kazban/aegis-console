import { toast } from 'react-hot-toast';

import { CustomToast, type ToastAction, type ToastType } from './CustomToast';

export interface ShowToastOptions {
  title: string;
  description?: string;
  type?: ToastType;
  duration?: number;
  className?: string;
  action?: ToastAction;
}

const DEFAULT_DURATION: Record<ToastType, number> = {
  success: 4000,
  info: 4000,
  warning: 6000,
  danger: Infinity,
};

export function showToast({
  title,
  description,
  type = 'info',
  duration = DEFAULT_DURATION[type],
  className,
  action,
}: ShowToastOptions): string {
  return toast.custom(
    t => (
      <CustomToast
        t={t}
        title={title}
        description={description}
        type={type}
        className={className}
        action={action}
      />
    ),
    { duration },
  );
}

showToast.success = (title: string, description?: string, duration?: number) =>
  showToast({ title, description, type: 'success', duration });

showToast.error = (title: string, description?: string, duration?: number, action?: ToastAction) =>
  showToast({ title, description, type: 'danger', duration, action });

showToast.warning = (title: string, description?: string, duration?: number) =>
  showToast({ title, description, type: 'warning', duration });

showToast.info = (title: string, description?: string, duration?: number) =>
  showToast({ title, description, type: 'info', duration });

showToast.dismiss = (toastId?: string) => {
  toast.dismiss(toastId);
};
