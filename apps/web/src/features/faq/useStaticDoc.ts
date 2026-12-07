import { useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';

import type { StaticDocSlug } from './types';

const ENGLISH = 'en-US';

export const staticDocQueryKeys = {
  all: ['static-doc'] as const,
  doc: (slug: StaticDocSlug, language: string = ENGLISH) =>
    [...staticDocQueryKeys.all, slug, language] as const,
};

/** A failed static file fetch. The message is for logs; the FAQ modal shows its own text. */
export class StaticDocFetchError extends Error {
  constructor(
    readonly status: number,
    statusText: string,
  ) {
    super(`Failed to fetch documentation: ${status} ${statusText}`);
    this.name = 'StaticDocFetchError';
  }
}

function failure(response: Response): StaticDocFetchError {
  return new StaticDocFetchError(response.status, response.statusText);
}

/** English lives at /assets/content/<slug>.md; another language reads its own folder first. */
export async function fetchStaticDoc(
  slug: StaticDocSlug,
  language: string = ENGLISH,
): Promise<string> {
  if (language !== ENGLISH) {
    const translated = await fetch(`/assets/content/${language}/${slug}.md`);
    if (translated.ok) return translated.text();
    // Only a missing translation falls back to English; other failures are real errors.
    if (translated.status !== 404) throw failure(translated);
  }
  const response = await fetch(`/assets/content/${slug}.md`);
  if (!response.ok) throw failure(response);
  return response.text();
}

export function useStaticDoc(slug: StaticDocSlug) {
  const { i18n } = useTranslation();
  const { language } = i18n;
  return useQuery({
    queryKey: staticDocQueryKeys.doc(slug, language),
    queryFn: () => fetchStaticDoc(slug, language),
    staleTime: Infinity,
    gcTime: 1000 * 60 * 60,
    // The FAQ modal shows its own error text.
    meta: { suppressErrorToast: true },
  });
}
