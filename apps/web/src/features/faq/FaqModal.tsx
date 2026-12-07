import { useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { BookOpen, FileText, HelpCircle, Search, X } from 'lucide-react';

import { ApiError } from '@aegis/api-client';
import { Button, EmptyState, Loader, Modal, Tabs } from '@aegis/ui';
import { MarkdownViewer, resolveApiErrorMessage } from '@aegis/web/core';

import type { FaqTab } from './types';
import { useFaqStore } from './useFaqStore';
import { useStaticDoc } from './useStaticDoc';

function FaqModalDialog() {
  const { t } = useTranslation();
  const { activeTab, searchQuery, closeModal, setActiveTab, setSearchQuery } = useFaqStore();
  const { data: content = '', isLoading, isError, error, refetch } = useStaticDoc(activeTab);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const tabItems = [
    {
      id: 'faq',
      label: t('faq.tabs.faq'),
      icon: <BookOpen className="w-4 h-4 mr-1.5" />,
    },
    {
      id: 'history',
      label: t('faq.tabs.history'),
      icon: <FileText className="w-4 h-4 mr-1.5" />,
    },
  ];

  return (
    <Modal
      size="lg"
      title={t('faq.title')}
      description={t('faq.description')}
      icon={
        <div className="p-2 rounded-lg bg-[var(--color-primary)]/10 text-[var(--color-primary)]">
          <HelpCircle className="w-5 h-5" />
        </div>
      }
      initialFocusRef={searchInputRef}
      onClose={closeModal}
      footer={
        <span className="mr-auto text-[11px] text-[var(--color-text-muted)]">
          <Trans
            i18nKey="faq.shortcut"
            components={{
              kbd: (
                <kbd className="font-mono px-1 py-0.5 rounded bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-secondary)]" />
              ),
            }}
          />
        </span>
      }
    >
      <div className="space-y-4">
        {/* Toolbar: Navigation Tabs & Search Filter */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <Tabs
            variant="segmented"
            value={activeTab}
            onChange={tabId => setActiveTab(tabId as FaqTab)}
            items={tabItems}
            aria-label={t('faq.viewsLabel')}
          />

          {/* Real-time search filter */}
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              role="searchbox"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={t('faq.searchPlaceholder')}
              className="w-full pl-9 pr-8 py-1.5 text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-main)] placeholder-[var(--color-text-muted)] focus:outline-hidden focus:border-[var(--color-primary)] transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label={t('faq.clearSearch')}
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text-main)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Modal Body / Markdown Content View */}
        <div className="min-h-[300px]">
          {isLoading && (
            <div className="flex flex-col items-center justify-center py-24 gap-3 text-[var(--color-text-muted)]">
              <Loader decorative size="lg" className="text-[var(--color-primary)]" />
              <span className="text-xs">{t('faq.loading')}</span>
            </div>
          )}

          {isError && (
            <EmptyState
              variant="dashed"
              title={t('faq.unavailableTitle')}
              description={
                error instanceof ApiError
                  ? resolveApiErrorMessage(error).description
                  : t('faq.unavailableDescription')
              }
              action={
                <Button variant="secondary" onClick={() => refetch()}>
                  {t('common.actions.retry')}
                </Button>
              }
              className="py-12"
            />
          )}

          {!isLoading && !isError && <MarkdownViewer content={content} searchQuery={searchQuery} />}
        </div>
      </div>
    </Modal>
  );
}

export function FaqModal() {
  const isOpen = useFaqStore(state => state.isOpen);
  if (!isOpen) {
    return null;
  }
  return <FaqModalDialog />;
}
