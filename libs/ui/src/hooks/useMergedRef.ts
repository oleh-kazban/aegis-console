import { type Ref, type RefCallback, useCallback } from 'react';

/** Merges refs into one callback ref. Pass the same number of refs on every render. */
export function useMergedRef<T>(...refs: (Ref<T> | undefined)[]): RefCallback<T> {
  return useCallback(
    (element: T | null) => {
      const cleanups = refs.map(ref => {
        if (typeof ref === 'function') {
          const cleanup = ref(element);
          return typeof cleanup === 'function' ? cleanup : () => ref(null);
        }
        if (ref) {
          ref.current = element;
        }
        return () => {
          if (ref) ref.current = null;
        };
      });
      return () => cleanups.forEach(cleanup => cleanup());
    },
    // The refs are the dependencies; their count is fixed per call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
    refs,
  );
}
