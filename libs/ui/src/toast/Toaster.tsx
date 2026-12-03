import { createPortal } from 'react-dom';
import { Toaster as HotToaster, type ToasterProps as HotToasterProps } from 'react-hot-toast';

import { useOverlayHost } from '../overlay-host';

export type ToasterProps = HotToasterProps;

export function Toaster({
  position = 'top-right',
  containerStyle,
  containerClassName,
  gutter = 8,
  toastOptions,
  children,
  ...props
}: ToasterProps) {
  const host = useOverlayHost();

  return createPortal(
    <HotToaster
      position={position}
      gutter={gutter}
      containerStyle={{ zIndex: 'var(--z-toast)', ...containerStyle }}
      containerClassName={containerClassName}
      toastOptions={{
        className: 'font-sans text-xs',
        ...toastOptions,
      }}
      {...props}
    >
      {children}
    </HotToaster>,
    host,
  );
}
