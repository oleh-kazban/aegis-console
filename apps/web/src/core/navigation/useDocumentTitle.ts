import { useEffect } from 'react';

import { useActiveServer } from '../server/useActiveServer';

import { buildDocumentTitle } from './document-title';

/** Sets the tab title while the caller is mounted. Pass `withServer: false` for routes outside a server scope. */
export function useDocumentTitle(page?: string, withServer = true): void {
  const { activeServer } = useActiveServer();
  const serverName = withServer ? activeServer?.name : undefined;

  useEffect(() => {
    const previous = document.title;
    document.title = buildDocumentTitle({ page, serverName });
    return () => {
      document.title = previous;
    };
  }, [page, serverName]);
}
