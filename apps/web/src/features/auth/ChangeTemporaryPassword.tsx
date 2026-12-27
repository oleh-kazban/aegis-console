import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { buildDocumentTitle } from '@aegis/web/core';

import { SignInHero } from './components/SignInHero';
import { TemporaryPasswordForm } from './components/TemporaryPasswordForm';

export function ChangeTemporaryPassword() {
  const { t } = useTranslation();
  const page = t('auth.changePassword.title');
  useEffect(() => {
    const previous = document.title;
    document.title = buildDocumentTitle({ page });
    return () => {
      document.title = previous;
    };
  }, [page]);

  return (
    <div className="min-h-screen min-w-80 flex flex-col justify-between bg-[var(--color-canvas)] text-[var(--color-text-main)] select-none">
      <main className="flex-1 flex flex-col items-center justify-center p-3 sm:p-6 lg:py-16 w-full">
        <div className="w-full min-w-70 max-w-120 sm:max-w-130 lg:max-w-280 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] overflow-hidden flex flex-col lg:flex-row">
          <SignInHero />
          <TemporaryPasswordForm />
        </div>
      </main>
    </div>
  );
}
