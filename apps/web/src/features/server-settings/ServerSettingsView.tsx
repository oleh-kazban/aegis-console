import { useState } from 'react';

import { KeywordConfirmation, Notice } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';

import { DangerZoneCard } from './components/DangerZoneCard';
import { ServerConfigCard } from './components/server-config/ServerConfigCard';
import { ServerSettingsForm } from './components/ServerSettingsForm';
import { ServerSettingsHeader } from './components/ServerSettingsHeader';
import { useServerSettingsPage } from './hooks/useServerSettingsPage';
import { CreateServerModal } from './CreateServerModal';

export function ServerSettingsView() {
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
            Server Settings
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
          <Notice variant="danger" title="Server Not Found">
            Unable to load configuration for the selected server. It may have been deleted or the ID
            is invalid.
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
            title="Delete Server Instance"
            description={`Are you sure you want to delete "${detail.name}"? This action removes the server from DayZ Server Manager. Game files and missions on disk remain intact.`}
            variant="danger"
            confirmLabel="Delete server"
            cancelLabel="Cancel"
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
