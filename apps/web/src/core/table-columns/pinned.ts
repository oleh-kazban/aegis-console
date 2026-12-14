// TD-UI-054: on phones the row actions stay at the right edge while the rest of the table scrolls
// under them. A pinned cell needs its own background. The menu column has a fixed width, so
// another pinned column can sit right next to it.
const PINNED = 'max-md:sticky max-md:z-10';

export const PINNED_HEAD = `${PINNED} max-md:bg-[var(--color-surface-subtle)]`;
export const PINNED_CELL = `${PINNED} max-md:bg-[var(--color-surface)]`;
export const PINNED_MENU =
  'max-md:right-0 max-md:w-14 max-md:min-w-14 max-md:px-2 max-md:last:pr-2';
