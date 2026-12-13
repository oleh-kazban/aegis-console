import { type KeyboardEvent, useState } from 'react';

export type TimeColumnKind = 'hour' | 'minute';

interface TimeColumnProps {
  kind: TimeColumnKind;
  heading: string;
  headingId: string;
  options: readonly number[];
  selected: number | null;
  isOptionDisabled: (option: number) => boolean;
  onSelect: (option: number) => void;
}

const CELL_BASE_CLASS =
  'flex h-7 w-full items-center justify-center rounded-lg font-mono text-xs tabular-nums transition-colors focus-visible:focus-ring select-none';

function getCellClass(selected: boolean, disabled: boolean): string {
  if (disabled) {
    return `${CELL_BASE_CLASS} cursor-not-allowed opacity-25 text-[var(--color-text-muted)]`;
  }
  if (selected) {
    return `${CELL_BASE_CLASS} bg-[var(--color-primary)] text-[var(--color-primary-fg)] font-medium hover:bg-[var(--color-primary-hover)]`;
  }
  return `${CELL_BASE_CLASS} text-[var(--color-text-main)] hover:bg-[var(--color-surface-hover)]`;
}

/**
 * One listbox column with a single Tab stop (roving tabindex): Up/Down/Home/End move within the
 * column, Left/Right jump to the other one. Disabled options are skipped.
 */
export function TimeColumn({
  kind,
  heading,
  headingId,
  options,
  selected,
  isOptionDisabled,
  onSelect,
}: TimeColumnProps) {
  const [focused, setFocused] = useState<number | null>(null);
  const tabStop =
    [focused, selected].find(
      option => option !== null && options.includes(option) && !isOptionDisabled(option),
    ) ?? options.find(option => !isOptionDisabled(option));

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    // Leaves browser shortcuts such as Alt+Left (back) alone.
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const button = event.currentTarget;
    let target: HTMLButtonElement | null | undefined;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const other: TimeColumnKind = event.key === 'ArrowLeft' ? 'hour' : 'minute';
      if (other !== kind) {
        target = button
          .closest('[data-time-columns]')
          ?.querySelector<HTMLButtonElement>(`[data-time-column="${other}"][tabindex="0"]`);
      }
    } else {
      const enabled = Array.from(
        button.parentElement?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [],
      );
      const index = enabled.indexOf(button);
      const moves: Partial<Record<string, number>> = {
        ArrowUp: index - 1,
        ArrowDown: index + 1,
        Home: 0,
        End: enabled.length - 1,
      };
      const next = moves[event.key];
      if (next === undefined) {
        return;
      }
      target = enabled[next];
    }
    event.preventDefault();
    target?.focus();
  };

  return (
    <div className={kind === 'hour' ? 'pr-1.5' : 'pl-1.5'}>
      <div
        id={headingId}
        className="mb-1.5 text-center text-micro font-medium uppercase tracking-wider text-[var(--color-text-muted)] select-none"
      >
        {heading}
      </div>
      <div
        role="listbox"
        aria-labelledby={headingId}
        className="max-h-52 space-y-0.5 overflow-y-auto pr-0.5"
      >
        {options.map(option => {
          const isDisabled = isOptionDisabled(option);
          const isSelected = selected === option;
          return (
            <button
              key={option}
              type="button"
              role="option"
              data-time-column={kind}
              aria-selected={isSelected}
              tabIndex={option === tabStop ? 0 : -1}
              disabled={isDisabled}
              onClick={() => onSelect(option)}
              onFocus={() => setFocused(option)}
              onKeyDown={handleKeyDown}
              className={getCellClass(isSelected, isDisabled)}
            >
              {String(option).padStart(2, '0')}
            </button>
          );
        })}
      </div>
    </div>
  );
}
