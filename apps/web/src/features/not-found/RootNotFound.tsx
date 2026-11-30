import { AuthedLayout } from '../../components/layout/AppLayouts';
import { useAuth } from '../auth';

import { NotFound } from './NotFound';

/** Root not-found page: inside the shell for signed-in users, bare (it redirects) otherwise. */
export function RootNotFound() {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? (
    <AuthedLayout>
      <NotFound />
    </AuthedLayout>
  ) : (
    <NotFound />
  );
}
