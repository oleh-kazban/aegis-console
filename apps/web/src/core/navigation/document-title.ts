import { PRODUCT_NAME } from '../edition';

export interface DocumentTitleParts {
  page?: string;
  serverName?: string;
}

export function buildDocumentTitle({ page, serverName }: DocumentTitleParts): string {
  if (!page) return PRODUCT_NAME;
  return [page, serverName, PRODUCT_NAME].filter(Boolean).join(' · ');
}
