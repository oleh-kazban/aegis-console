import { useTranslation } from 'react-i18next';

import { Navigate, useNavigate } from '@tanstack/react-router';
import { Compass, LayoutDashboard } from 'lucide-react';

import { PageContainer } from '@aegis/web/components';

import { ErrorPage } from '../../components/layout/ErrorPage';
import { useDocumentTitle } from '../../core/navigation/useDocumentTitle';
import { useAuth } from '../auth';

function NotFoundPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  useDocumentTitle(t('shell.notFound.documentTitle'), false);

  return (
    <PageContainer>
      <ErrorPage
        icon={Compass}
        label={t('shell.notFound.label')}
        title={t('shell.notFound.title')}
        description={t('shell.notFound.description')}
        primaryAction={{
          label: t('shell.notFound.backToDashboard'),
          icon: LayoutDashboard,
          onClick: () => void navigate({ to: '/dashboard' }),
        }}
        hint={t('shell.notFound.hint')}
      />
    </PageContainer>
  );
}

export function NotFound() {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return <Navigate to="/sign-in" />;
  return <NotFoundPage />;
}
