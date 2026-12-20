import { useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Map as MapIcon, RefreshCw, Upload } from 'lucide-react';

import { Button, Card, EmptyState, Notice, Select } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';
import { useActiveServer } from '@aegis/web/core';

import { DayZMapCanvas, type LootOverlayMode } from '../components/DayZMapCanvas';
import { ImportMapPackModal } from '../components/ImportMapPackModal';
import { worldQueries } from '../world.queries';

import { filterLootItems, filterLootSpawnPoints } from './loot/loot-filters';
import { resolveLootPack } from './loot/loot-pack';
import { LootFilters } from './loot/LootFilters';
import { LootItemList } from './loot/LootItemList';

export function LootHeatmapView() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { servers, activeServer, isLoading } = useActiveServer();

  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [selectedItemName, setSelectedItemName] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [usageFilter, setUsageFilter] = useState('all');
  const [zeroSpawnOnly, setZeroSpawnOnly] = useState(false);
  const [displayMode, setDisplayMode] = useState<LootOverlayMode>('both');
  const [showZones, setShowZones] = useState(true);

  const packsQuery = useQuery(worldQueries.mapPacks());
  const lootQuery = useQuery(worldQueries.loot(activeServer?.id ?? ''));

  const packs = packsQuery.data?.maps ?? [];
  const loot = lootQuery.data;
  const waitingForData = packsQuery.isPending || lootQuery.isPending;
  const {
    activePack,
    mismatch: packMismatch,
    guessed: guessedPack,
  } = resolveLootPack({
    packs,
    selectedMapId,
    matchedMapId: loot?.matchedMapId,
    worldKnown: Boolean(loot?.worldName),
    worldName: loot?.worldName,
    waiting: waitingForData,
  });

  const landmarksQuery = useQuery(worldQueries.landmarks(activePack?.id ?? ''));

  const selectedItem = selectedItemName
    ? (loot?.items.find(item => item.name === selectedItemName) ?? null)
    : null;

  const filteredItems = useMemo(
    () =>
      filterLootItems(loot?.items ?? [], {
        query: itemSearch,
        categoryFilter,
        usageFilter,
        zeroSpawnOnly,
      }),
    [loot, itemSearch, categoryFilter, usageFilter, zeroSpawnOnly],
  );

  const filteredSpawnPoints = useMemo(
    () =>
      filterLootSpawnPoints(loot?.spawnPoints ?? [], { selectedItem, categoryFilter, usageFilter }),
    [loot, selectedItem, categoryFilter, usageFilter],
  );

  if (isLoading && !activeServer) {
    return (
      <PageContainer>
        <div className="h-64 animate-pulse rounded-2xl bg-[var(--color-surface-subtle)]" />
      </PageContainer>
    );
  }

  if (servers.length === 0 || !activeServer) {
    return (
      <PageContainer>
        <div className="space-y-6">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
            {t('world.loot.title')}
          </h1>
          <EmptyServersState onAddServer={() => void navigate({ to: '/settings/server' })} />
        </div>
      </PageContainer>
    );
  }

  const mapOptions = packs.map(p => ({
    value: p.id,
    label: p.source?.dayzMinorVersion
      ? `${p.displayName} (v${p.source.dayzMinorVersion})`
      : p.displayName,
  }));

  const world = loot?.worldName ?? t('world.common.unknownWorld');
  const importButton = (
    <Button variant="primary" leftIcon={Upload} onClick={() => setImportOpen(true)}>
      {t('world.mapPacks.importCta')}
    </Button>
  );

  const resetItem = (apply: () => void) => {
    apply();
    setSelectedItemName(null);
  };

  return (
    <PageContainer>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border)] pb-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
              {t('world.loot.title')}
            </h1>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              <Trans
                i18nKey="world.loot.subtitle"
                values={{
                  name: activeServer.name,
                  buildings: loot?.diagnostics.buildingsCount ?? 0,
                  items: loot?.items.length ?? 0,
                }}
                components={{
                  name: <span className="font-semibold text-[var(--color-text-main)]" />,
                }}
              />
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {packs.length > 0 && (
              <div className="w-52">
                <Select
                  id="loot-map-pack-select"
                  aria-label={t('world.common.selectMapPack')}
                  placeholder={t('world.common.selectMapPack')}
                  value={activePack?.id ?? null}
                  options={mapOptions}
                  onChange={value => setSelectedMapId(value)}
                />
              </div>
            )}
            <Button variant="secondary" leftIcon={Upload} onClick={() => setImportOpen(true)}>
              {t('world.mapPacks.manageButton')}
            </Button>
            <Button
              variant="ghost"
              icon={RefreshCw}
              isLoading={lootQuery.isFetching}
              onClick={() => void lootQuery.refetch()}
              aria-label={t('world.common.refresh')}
            />
          </div>
        </div>

        {packMismatch && (
          <Notice variant="warning" action={importButton}>
            {t(activePack ? 'world.loot.shownPackMismatch' : 'world.loot.packMismatch', { world })}
          </Notice>
        )}

        {guessedPack && !selectedMapId && (
          <Notice variant="info">{t('world.loot.worldUnknownHint')}</Notice>
        )}

        {waitingForData && (
          <div className="h-64 animate-pulse rounded-2xl bg-[var(--color-surface-subtle)]" />
        )}

        {!waitingForData && !activePack && !packMismatch && (
          <Card>
            <EmptyState
              icon={<MapIcon className="h-8 w-8" />}
              title={t('world.mapPacks.emptyTitle')}
              description={t('world.mapPacks.emptyDescription', { world })}
              action={importButton}
            />
          </Card>
        )}

        {activePack && (
          <>
            <LootFilters
              categories={loot?.categories ?? []}
              usages={loot?.usages ?? []}
              zeroSpawnItems={loot?.diagnostics.zeroSpawnItems ?? 0}
              zoneCount={loot?.zones.length ?? 0}
              categoryFilter={categoryFilter}
              usageFilter={usageFilter}
              zeroSpawnOnly={zeroSpawnOnly}
              displayMode={displayMode}
              showZones={showZones}
              onCategoryChange={value => resetItem(() => setCategoryFilter(value))}
              onUsageChange={value => resetItem(() => setUsageFilter(value))}
              onZeroSpawnToggle={() => setZeroSpawnOnly(v => !v)}
              onDisplayModeChange={setDisplayMode}
              onZonesToggle={() => setShowZones(v => !v)}
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
              <LootItemList
                hasMissionFiles={Boolean(loot?.missionPath)}
                filteredItems={filteredItems}
                matchingBuildings={filteredSpawnPoints.length}
                itemSearch={itemSearch}
                selectedItem={selectedItem}
                onItemSearchChange={setItemSearch}
                onSelectItem={setSelectedItemName}
              />

              <div className="lg:col-span-3">
                <DayZMapCanvas
                  key={activePack.id}
                  pack={activePack}
                  landmarks={landmarksQuery.data?.landmarks ?? []}
                  lootPoints={filteredSpawnPoints}
                  lootDisplayMode={displayMode}
                  zones={showZones ? (loot?.zones ?? []) : []}
                />
              </div>
            </div>
          </>
        )}
      </div>

      {importOpen && (
        <ImportMapPackModal
          packs={packs}
          onImported={mapId => setSelectedMapId(mapId)}
          onClose={() => setImportOpen(false)}
        />
      )}
    </PageContainer>
  );
}
