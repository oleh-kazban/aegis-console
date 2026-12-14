import type { ReactNode } from 'react';

/** A dash for the eye, words for a screen reader. */
export function NoValue({ label }: { label: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label}</span>
    </>
  );
}

/** A second line of a cell: a ban reason, a note. */
export function Detail({ children }: { children: ReactNode }) {
  return <div className="wrap-anywhere text-[var(--color-text-secondary)]">{children}</div>;
}
