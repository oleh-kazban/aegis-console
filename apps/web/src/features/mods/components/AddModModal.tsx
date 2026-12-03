import { useState } from 'react';

import { FolderPlus, Link2, PackagePlus, Search } from 'lucide-react';

import { MOD_LOAD_TARGET, type ModLoadTarget } from '@aegis/api-contracts';
import { Modal, TabContent, Tabs } from '@aegis/ui';
import { useDiscardGuardSlot } from '@aegis/web/core';

import { MODAL_TITLE_BY_TARGET } from './add-mod/add-mod.utils';
import { LocalModTab } from './add-mod/LocalModTab';
import { UrlLookupTab } from './add-mod/UrlLookupTab';
import { WorkshopSearchTab } from './add-mod/WorkshopSearchTab';

export interface AddModModalProps {
  isOpen: boolean;
  serverId: string;
  installedWorkshopIds: Set<string>;
  onClose: () => void;
}

type AddModTab = 'url' | 'search' | 'local';

const MODAL_TAB_ITEMS = [
  { id: 'url', label: 'URL / ID / Collection', icon: <Link2 className="w-3.5 h-3.5" /> },
  { id: 'search', label: 'Search Workshop', icon: <Search className="w-3.5 h-3.5" /> },
  { id: 'local', label: 'Local Mod', icon: <FolderPlus className="w-3.5 h-3.5" /> },
];

function AddModDialog({
  serverId,
  installedWorkshopIds,
  onClose,
}: Omit<AddModModalProps, 'isOpen'>) {
  const [activeTab, setActiveTab] = useState<AddModTab>('url');
  const [loadTargetByTab, setLoadTargetByTab] = useState<Record<AddModTab, ModLoadTarget>>({
    url: MOD_LOAD_TARGET.CLIENT_SERVER,
    search: MOD_LOAD_TARGET.CLIENT_SERVER,
    local: MOD_LOAD_TARGET.SERVER_ONLY,
  });

  const { slotRef, runGuarded } = useDiscardGuardSlot();
  const requestClose = () => runGuarded(onClose);

  const updateTabLoadTarget = (tab: AddModTab, target: ModLoadTarget) => {
    setLoadTargetByTab(prev => ({ ...prev, [tab]: target }));
  };

  const modalTitle = MODAL_TITLE_BY_TARGET[loadTargetByTab[activeTab]];

  return (
    <Modal
      size="lg"
      title={modalTitle}
      description="Resolve a Steam Workshop item or collection, search Workshop, or register a local mod"
      icon={
        <div className="p-2 rounded-lg bg-[var(--color-primary-light)] text-[var(--color-primary)]">
          <PackagePlus className="w-5 h-5" />
        </div>
      }
      onClose={requestClose}
    >
      <Tabs
        value={activeTab}
        onChange={val => setActiveTab(val as AddModTab)}
        items={MODAL_TAB_ITEMS}
        aria-label="Add mod source"
      >
        <TabContent value="url">
          <UrlLookupTab
            serverId={serverId}
            installedWorkshopIds={installedWorkshopIds}
            loadTarget={loadTargetByTab.url}
            onLoadTargetChange={target => updateTabLoadTarget('url', target)}
            onClose={onClose}
            onCancel={requestClose}
          />
        </TabContent>
        <TabContent value="search">
          <WorkshopSearchTab
            serverId={serverId}
            installedWorkshopIds={installedWorkshopIds}
            loadTarget={loadTargetByTab.search}
            onLoadTargetChange={target => updateTabLoadTarget('search', target)}
            onClose={onClose}
            onCancel={requestClose}
          />
        </TabContent>
        {/* Kept mounted so typed local-mod input survives tab switches (DSM-00138). */}
        <TabContent value="local" forceMount>
          <LocalModTab
            serverId={serverId}
            loadTarget={loadTargetByTab.local}
            onLoadTargetChange={target => updateTabLoadTarget('local', target)}
            onClose={onClose}
            discardGuardSlot={slotRef}
          />
        </TabContent>
      </Tabs>
    </Modal>
  );
}

export function AddModModal({ isOpen, serverId, installedWorkshopIds, onClose }: AddModModalProps) {
  if (!isOpen) return null;
  return (
    <AddModDialog
      serverId={serverId}
      installedWorkshopIds={installedWorkshopIds}
      onClose={onClose}
    />
  );
}
