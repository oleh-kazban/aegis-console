import { toast } from 'react-hot-toast';

import { CustomToast, type ToastType } from './CustomToast';

export interface ShowToastOptions {
  title: string;
  description?: string;
  type?: ToastType;
  duration?: number;
  className?: string;
}

export function showToast({
  title,
  description,
  type = 'info',
  duration = 4000,
  className,
}: ShowToastOptions): string {
  return toast.custom(
    t => (
      <CustomToast
        t={t}
        title={title}
        description={description}
        type={type}
        className={className}
      />
    ),
    { duration },
  );
}

showToast.success = (title: string, description?: string, duration?: number) =>
  showToast({ title, description, type: 'success', duration });

showToast.error = (title: string, description?: string, duration?: number) =>
  showToast({ title, description, type: 'danger', duration });

showToast.warning = (title: string, description?: string, duration?: number) =>
  showToast({ title, description, type: 'warning', duration });

showToast.info = (title: string, description?: string, duration?: number) =>
  showToast({ title, description, type: 'info', duration });

showToast.dismiss = (toastId?: string) => {
  toast.dismiss(toastId);
};
