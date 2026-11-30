import { Navigate, useNavigate } from '@tanstack/react-router';
import { Compass, LayoutDashboard } from 'lucide-react';

import { PageContainer } from '@aegis/web/components';

import { ErrorPage } from '../../components/layout/ErrorPage';
import { useDocumentTitle } from '../../core/navigation/useDocumentTitle';
import { useAuth } from '../auth';

function NotFoundPage() {
  const navigate = useNavigate();
  useDocumentTitle('Page not found', false);

  return (
    <PageContainer>
      <ErrorPage
        icon={Compass}
        label="ERROR 404"
        title="Page not found"
        description="The page you are looking for does not exist or has been moved."
        primaryAction={{
          label: 'Back to dashboard',
          icon: LayoutDashboard,
          onClick: () => void navigate({ to: '/dashboard' }),
        }}
        hint="If you entered the address manually, check it and try again."
      />
    </PageContainer>
  );
}

export function NotFound() {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return <Navigate to="/sign-in" />;
  return <NotFoundPage />;
}
