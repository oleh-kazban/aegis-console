import { useTranslation } from 'react-i18next';

import { Server, ShieldCheck } from 'lucide-react';

import { FlavorText } from '../../flavor-text';

export function SignInHero() {
  const { t } = useTranslation();
  return (
    <div className="w-full lg:w-120 xl:w-130 lg:min-h-130 relative p-5 sm:p-8 lg:p-10 flex flex-col justify-between overflow-hidden shrink-0 bg-[var(--color-surface-subtle)]">
      {/* Chernarus Panorama & Scrim */}
      <div
        className="absolute inset-0 bg-cover bg-center pointer-events-none"
        style={{ backgroundImage: "url('/assets/images/dark-misty-chernarus-bg.png')" }}
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(180deg, rgba(16, 42, 64, 0.31) 0%, rgba(29, 57, 76, 0.5) 40%, rgba(16, 42, 64, 0.95) 100%)',
        }}
      />

      {/* Top Workspace Badge */}
      <div className="relative z-10 flex items-center gap-2 text-white/70">
        <Server className="w-4 h-4 shrink-0" />
        <span className="text-micro font-medium tracking-widest uppercase">
          {t('auth.hero.badge')}
        </span>
      </div>

      {/* Bottom Welcome Message & Security Pillar */}
      <div className="relative z-10 space-y-6 mt-8 sm:mt-12 lg:mt-0">
        <div className="space-y-3">
          <FlavorText variant="hero" />
          {/* eslint-disable-next-line aegis/no-arbitrary-value -- 13 px text and line height, no equal token (D3) */}
          <p className="text-xs sm:text-[13px] text-white/80 leading-[1.7] max-w-sm">
            {t('auth.hero.text')}
          </p>
        </div>

        <div className="pt-6 border-t border-white/15 flex items-center gap-3">
          <div className="w-8.5 h-8.5 rounded-lg bg-white/10 backdrop-blur-sm flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4.5 h-4.5 text-white" />
          </div>
          <div className="space-y-0.5">
            <span className="text-caption font-medium text-white block leading-tight">
              {t('auth.hero.secureTitle')}
            </span>
            <span className="text-micro text-white/60 block leading-tight">
              {t('auth.hero.secureText')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
