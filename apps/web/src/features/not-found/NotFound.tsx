import { useTranslation } from 'react-i18next';

import {
  Navigate,
  useCanGoBack,
  useLocation,
  useNavigate,
  useRouter,
} from '@tanstack/react-router';
import { ArrowLeft, Compass, LayoutDashboard } from 'lucide-react';

import { PageContainer } from '@aegis/web/components';

import { ErrorPage } from '../../components/layout/ErrorPage';
import { useDocumentTitle } from '../../core/navigation/useDocumentTitle';
import { useAuth } from '../auth';

function NotFoundPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const { pathname } = useLocation();
  useDocumentTitle(t('shell.notFound.documentTitle'), false);

  return (
    <PageContainer>
      <ErrorPage
        icon={Compass}
        label={t('shell.notFound.label')}
        title={t('shell.notFound.title')}
        description={t('shell.notFound.description')}
        path={pathname}
        pathLabel={t('shell.notFound.pathLabel')}
        primaryAction={{
          label: t('shell.notFound.backToDashboard'),
          icon: LayoutDashboard,
          onClick: () => void navigate({ to: '/dashboard' }),
        }}
        secondaryAction={
          canGoBack
            ? {
                label: t('shell.notFound.goBack'),
                icon: ArrowLeft,
                onClick: () => router.history.back(),
              }
            : undefined
        }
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
