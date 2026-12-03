import { useId } from 'react';

import { MOD_IMPORT_MODE, type ModImportMode } from '@aegis/api-contracts';

function StrategyOption({
  mode,
  strategy,
  disabled,
  title,
  description,
  onChange,
}: {
  mode: ModImportMode;
  strategy: ModImportMode;
  disabled: boolean;
  title: string;
  description: string;
  onChange: (mode: ModImportMode) => void;
}) {
  const inputId = useId();
  return (
    <label
      htmlFor={inputId}
      className={`flex items-start gap-3 p-3 rounded-lg border transition-colors ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${
        strategy === mode
          ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/5'
          : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)]'
      }`}
    >
      <input
        id={inputId}
        type="radio"
        name="import-strategy"
        value={mode}
        checked={strategy === mode}
        disabled={disabled}
        onChange={() => onChange(mode)}
        className="mt-0.5 text-[var(--color-primary)] focus:ring-[var(--color-primary)]"
      />
      <div className="text-left text-xs font-medium text-[var(--color-text-main)]">
        {title}
        <span className="text-[11px] font-normal leading-normal text-[var(--color-text-muted)] block mt-0.5">
          {description}
        </span>
      </div>
    </label>
  );
}

export function StrategySelector({
  strategy,
  disabled,
  onChange,
}: {
  strategy: ModImportMode;
  disabled: boolean;
  onChange: (mode: ModImportMode) => void;
}) {
  return (
    <div className="space-y-2">
      <span className="block text-xs font-semibold text-[var(--color-text-main)]">
        Import Strategy
      </span>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <StrategyOption
          mode={MOD_IMPORT_MODE.MERGE}
          strategy={strategy}
          disabled={disabled}
          title="Merge with existing"
          description="Appends new mods, skips duplicates. Preserves existing order."
          onChange={onChange}
        />
        <StrategyOption
          mode={MOD_IMPORT_MODE.REPLACE}
          strategy={strategy}
          disabled={disabled}
          title="Replace all workshop mods"
          description="Workshop mods follow the preset order; mods not in it are removed. Installed mods keep their settings and local mods keep their position."
          onChange={onChange}
        />
      </div>
    </div>
  );
}
