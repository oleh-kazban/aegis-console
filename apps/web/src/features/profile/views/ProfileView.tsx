import { useTranslation } from 'react-i18next';

import { PageContainer } from '@aegis/web/components';

import { useProfileQuery } from '../api/profile.queries';
import { ActiveSessionsCard } from '../components/ActiveSessionsCard';
import { PasswordRotationCard } from '../components/PasswordRotationCard';
import { ProfileIdentityCard } from '../components/ProfileIdentityCard';
import { ThemeSelectorCard } from '../components/ThemeSelectorCard';

export function ProfileView() {
  const { t } = useTranslation();
  const { data: profile, isLoading } = useProfileQuery();

  return (
    <PageContainer>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('profile.view.title')}
          </h1>
          <p className="text-sm text-[var(--color-text-muted)] mt-1">
            {t('profile.view.subtitle')}
          </p>
        </div>

        <ProfileIdentityCard
          key={profile?.id ?? 'loading'}
          profile={profile}
          isLoading={isLoading}
        />
        <ThemeSelectorCard />
        <PasswordRotationCard />
        <ActiveSessionsCard />
      </div>
    </PageContainer>
  );
}
