import { useTranslation } from 'react-i18next';

import { Moon, Sun } from 'lucide-react';

import { useTheme } from './theme.context';

interface ThemeToggleButtonProps {
  className?: string;
}

export function ThemeToggleButton({ className = '' }: ThemeToggleButtonProps) {
  const { t } = useTranslation();
  const { mode, toggleTheme } = useTheme();
  const isDark = mode === 'dark';
  const label = isDark ? t('theme.toggle.toLight') : t('theme.toggle.toDark');

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`p-2 rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-main)] transition-colors cursor-pointer ${className}`}
      onClick={toggleTheme}
    >
      {isDark ? <Sun className="w-[19px] h-[19px]" /> : <Moon className="w-[19px] h-[19px]" />}
    </button>
  );
}
