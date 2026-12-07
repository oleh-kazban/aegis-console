import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { KeywordConfirmation, Notice } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';

import { DangerZoneCard } from './components/DangerZoneCard';
import { ServerConfigCard } from './components/server-config/ServerConfigCard';
import { ServerSettingsForm } from './components/ServerSettingsForm';
import { ServerSettingsHeader } from './components/ServerSettingsHeader';
import { useServerSettingsPage } from './hooks/useServerSettingsPage';
import { CreateServerModal } from './CreateServerModal';

export function ServerSettingsView() {
  const { t } = useTranslation();
  const {
    servers,
    activeServer,
    detail,
    detailError,
    isLoading,
    isServerLocked,
    isDeleteDisabled,
    updateMutationPending,
    isDeleting,
    handleSave,
    handleConfirmDelete,
  } = useServerSettingsPage();

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [formHasChanges, setFormHasChanges] = useState(false);

  if (isLoading) {
    return (
      <PageContainer>
        <div className="space-y-6">
          <div className="h-8 w-64 bg-[var(--color-surface-subtle)] animate-pulse rounded" />
          <div className="h-48 bg-[var(--color-surface-subtle)] animate-pulse rounded-2xl" />
          <div className="h-64 bg-[var(--color-surface-subtle)] animate-pulse rounded-2xl" />
        </div>
      </PageContainer>
    );
  }

  if (servers.length === 0) {
    return (
      <PageContainer>
        <div className="space-y-6">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('serverSettings.page.title')}
          </h1>
          <EmptyServersState onAddServer={() => setIsCreateModalOpen(true)} />
          <CreateServerModal
            isOpen={isCreateModalOpen}
            onClose={() => setIsCreateModalOpen(false)}
          />
        </div>
      </PageContainer>
    );
  }

  if (detailError || !activeServer || !detail) {
    return (
      <PageContainer>
        <div>
          <Notice variant="danger" title={t('serverSettings.page.notFoundTitle')}>
            {t('serverSettings.page.notFoundBody')}
          </Notice>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="space-y-8">
        <ServerSettingsHeader
          detail={detail}
          hasChanges={formHasChanges}
          isSaving={updateMutationPending}
          onAddServer={() => setIsCreateModalOpen(true)}
        />

        {/* Structured Configuration Form */}
        <ServerSettingsForm
          key={`form-${detail.id}`}
          detail={detail}
          onSave={handleSave}
          isSaving={updateMutationPending}
          onHasChangesChange={setFormHasChanges}
        />

        <ServerConfigCard
          key={`config-${detail.id}`}
          serverId={detail.id}
          serverName={detail.name}
          isServerRunning={isServerLocked}
        />

        <DangerZoneCard
          isServerLocked={isServerLocked}
          isDeleteDisabled={isDeleteDisabled}
          onDelete={() => setShowDeleteConfirm(true)}
        />

        {/* Confirmation Modal */}
        {showDeleteConfirm && (
          <KeywordConfirmation
            keyword={detail.name}
            title={t('serverSettings.delete.title')}
            description={t('serverSettings.delete.confirmDescription', { name: detail.name })}
            variant="danger"
            confirmLabel={t('serverSettings.delete.button')}
            cancelLabel={t('common.actions.cancel')}
            isLoading={isDeleting}
            onConfirm={() => handleConfirmDelete(() => setShowDeleteConfirm(false))}
            onCancel={() => setShowDeleteConfirm(false)}
          />
        )}

        {/* Create Server Modal */}
        <CreateServerModal isOpen={isCreateModalOpen} onClose={() => setIsCreateModalOpen(false)} />
      </div>
    </PageContainer>
  );
}
