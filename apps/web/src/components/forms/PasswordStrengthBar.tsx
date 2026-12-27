import { useTranslation } from 'react-i18next';

import { Check } from 'lucide-react';

import { checkPasswordRules, PASSWORD_MIN_LENGTH } from '@aegis/api-contracts';

export interface PasswordStrengthBarProps {
  password: string;
  className?: string;
}

export function PasswordStrengthBar({ password = '', className = '' }: PasswordStrengthBarProps) {
  const { t } = useTranslation();
  const rules = checkPasswordRules(password);
  const hasLength = rules.lengthOk;
  const hasNumber = rules.number;
  const hasSymbol = rules.symbol;
  const hasUpper = rules.upper;
  const hasLower = rules.lower;
  const hasNoWhitespace = rules.noWhitespace;

  const checklist = [
    { label: t('profile.strength.rules.length', { min: PASSWORD_MIN_LENGTH }), valid: hasLength },
    { label: t('profile.strength.rules.number'), valid: hasNumber },
    { label: t('profile.strength.rules.symbol'), valid: hasSymbol },
    { label: t('profile.strength.rules.upper'), valid: hasUpper },
    { label: t('profile.strength.rules.lower'), valid: hasLower },
    { label: t('profile.strength.rules.noSpaces'), valid: hasNoWhitespace },
  ];

  const metCount = [hasLength, hasNumber, hasSymbol, hasUpper, hasLower, hasNoWhitespace].filter(
    Boolean,
  ).length;

  let score = 0;
  let label = t('profile.strength.empty');
  let barColorClass = 'bg-[var(--color-border-subtle)]';
  let labelColorClass = 'text-[var(--color-text-muted)]';

  if (password.length > 0) {
    if (metCount <= 2) {
      score = 1;
      label = t('profile.strength.weak');
      barColorClass = 'bg-[var(--color-status-danger)]';
      labelColorClass = 'text-[var(--color-status-danger)]';
    } else if (metCount <= 4) {
      score = 2;
      label = t('profile.strength.fair');
      barColorClass = 'bg-[var(--color-status-warning)]';
      labelColorClass = 'text-[var(--color-status-warning)]';
    } else if (metCount === 5) {
      score = 3;
      label = t('profile.strength.good');
      barColorClass = 'bg-[var(--color-primary)]';
      labelColorClass = 'text-[var(--color-primary)]';
    } else {
      score = 4;
      label = t('profile.strength.strong');
      barColorClass = 'bg-[var(--color-status-success)]';
      labelColorClass = 'text-[var(--color-status-success)]';
    }
  }

  return (
    <div className={`space-y-2 mt-2 ${className}`.trim()}>
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--color-text-muted)]">{t('profile.strength.label')}</span>
        <span className={`font-semibold transition-colors ${labelColorClass}`}>{label}</span>
      </div>

      {/* 4 Segmented Strength Blocks */}
      <div className="grid grid-cols-4 gap-1.5 h-1.5 w-full">
        {[0, 1, 2, 3].map(index => {
          const isFilled = index < score;
          return (
            <div
              key={index}
              className={`h-full rounded-full transition-colors duration-200 ${
                isFilled ? barColorClass : 'bg-[var(--color-border-subtle)]'
              }`}
            />
          );
        })}
      </div>

      {/* Fluid Wrapping Rows: tight natural flow without artificial column gutters */}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 pt-1">
        {checklist.map(item => (
          <div
            key={item.label}
            className={`flex items-center gap-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              item.valid ? 'text-[var(--color-success)]' : 'text-[var(--color-text-muted)]'
            }`}
          >
            {item.valid ? (
              <Check
                aria-hidden="true"
                // eslint-disable-next-line aegis/no-arbitrary-value -- icon stroke weight, no token form
                className="w-3.5 h-3.5 text-[var(--color-success)] shrink-0 stroke-[2.5]"
              />
            ) : (
              <span
                aria-hidden="true"
                className="w-3.5 h-3.5 flex items-center justify-center shrink-0"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-text-muted)]/50" />
              </span>
            )}
            <span>{item.label}</span>
            <span className="sr-only">
              {t(item.valid ? 'profile.strength.met' : 'profile.strength.notMet')}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
