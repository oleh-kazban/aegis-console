import { useId } from 'react';
import { useTranslation } from 'react-i18next';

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
        <span className="text-caption font-normal leading-normal text-[var(--color-text-muted)] block mt-0.5">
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
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <span className="block text-xs font-semibold text-[var(--color-text-main)]">
        {t('mods.import.strategy.title')}
      </span>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <StrategyOption
          mode={MOD_IMPORT_MODE.MERGE}
          strategy={strategy}
          disabled={disabled}
          title={t('mods.import.strategy.merge')}
          description={t('mods.import.strategy.mergeHint')}
          onChange={onChange}
        />
        <StrategyOption
          mode={MOD_IMPORT_MODE.REPLACE}
          strategy={strategy}
          disabled={disabled}
          title={t('mods.import.strategy.replace')}
          description={t('mods.import.strategy.replaceHint')}
          onChange={onChange}
        />
      </div>
    </div>
  );
}
