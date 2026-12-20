import { useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  Crosshair,
  Map as MapIcon,
  RefreshCw,
  Search,
  ShieldAlert,
  Upload,
  Users,
} from 'lucide-react';

import type {
  MapPackManifestDto,
  ServerTacticalMapResponseDto,
  TacticalPlayerDto,
} from '@aegis/api-contracts';
import { Button, Card, EmptyState, Input, Notice, Select } from '@aegis/ui';
import { EmptyServersState, PageContainer } from '@aegis/web/components';
import { useActiveServer } from '@aegis/web/core';

import { DayZMapCanvas } from '../components/DayZMapCanvas';
import { ImportMapPackModal } from '../components/ImportMapPackModal';
import { PlayerTelemetryPanel } from '../components/PlayerTelemetryPanel';
import { worldQueries } from '../world.queries';

export function TacticalMapView() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { servers, activeServer, isLoading } = useActiveServer();

  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [playerSearch, setPlayerSearch] = useState('');
  const [showEvents, setShowEvents] = useState(true);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<{ x: number; z: number; key: number } | null>(
    null,
  );

  const packsQuery = useQuery(worldQueries.mapPacks());
  const tacticalQuery = useQuery(worldQueries.tactical(activeServer?.id ?? ''));

  const packs = packsQuery.data?.maps ?? [];
  const tactical = tacticalQuery.data;
  const { world, worldKnown, compatiblePacks, matchedPack, activePack, isWorldMismatch } =
    resolveTacticalPack(packs, tactical, selectedMapId, tacticalQuery.isPending);

  const landmarksQuery = useQuery(worldQueries.landmarks(activePack?.id ?? ''));

  const selectedPlayer = useMemo(() => {
    if (!selectedPlayerId) return null;
    return tactical?.players.find(p => p.id === selectedPlayerId) ?? null;
  }, [tactical, selectedPlayerId]);

  const filteredPlayers = useMemo(() => {
    const list = tactical?.players ?? [];
    const q = playerSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(p => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
  }, [tactical, playerSearch]);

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
            {t('world.tactical.title')}
          </h1>
          <EmptyServersState onAddServer={() => void navigate({ to: '/settings/server' })} />
        </div>
      </PageContainer>
    );
  }

  const showLoading =
    !activePack && !isWorldMismatch && (tacticalQuery.isPending || packsQuery.isPending);
  const showEmpty = !activePack && !isWorldMismatch && !showLoading;

  const mapOptions = compatiblePacks.map(p => ({
    value: p.id,
    label: p.source?.dayzMinorVersion
      ? `${p.displayName} (v${p.source.dayzMinorVersion})`
      : p.displayName,
  }));

  return (
    <PageContainer>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border)] pb-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text-main)]">
              {t('world.tactical.title')}
            </h1>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              <Trans
                i18nKey="world.tactical.subtitle"
                values={{
                  name: activeServer.name,
                  world: tactical?.worldName ?? t('world.common.unknownWorld'),
                }}
                components={{
                  name: <span className="font-semibold text-[var(--color-text-main)]" />,
                }}
              />
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {packs.length > 0 && activePack && (
              <div className="w-52">
                <Select
                  id="tactical-map-pack-select"
                  aria-label={t('world.common.selectMapPack')}
                  value={activePack.id}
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
              isLoading={tacticalQuery.isFetching}
              onClick={() => void tacticalQuery.refetch()}
              aria-label={t('world.common.refresh')}
            />
          </div>
        </div>

        {isWorldMismatch && (
          <Notice
            variant="warning"
            title={t('world.map.noMatchTitle')}
            action={
              <Button variant="secondary" leftIcon={Upload} onClick={() => setImportOpen(true)}>
                {t('world.mapPacks.importCta')}
              </Button>
            }
          >
            {t('world.map.noMatchDescription', { world })}
          </Notice>
        )}

        {!worldKnown && activePack && tactical && !matchedPack && (
          <Notice variant="info">{t('world.map.worldUnknownHint')}</Notice>
        )}

        {showLoading && (
          <div
            className="h-64 animate-pulse rounded-2xl bg-[var(--color-surface-subtle)]"
            role="status"
            aria-label={t('world.map.loading')}
          />
        )}

        {showEmpty && (
          <Card>
            <EmptyState
              icon={<MapIcon className="h-8 w-8" />}
              title={t('world.mapPacks.emptyTitle')}
              description={t('world.mapPacks.emptyDescription', {
                world: world ?? t('world.common.unknownWorld'),
              })}
              action={
                <Button variant="primary" leftIcon={Upload} onClick={() => setImportOpen(true)}>
                  {t('world.mapPacks.importCta')}
                </Button>
              }
            />
          </Card>
        )}

        {activePack && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
            <div className="lg:col-span-3">
              <DayZMapCanvas
                key={activePack.id}
                pack={activePack}
                landmarks={landmarksQuery.data?.landmarks ?? []}
                players={tactical?.players ?? []}
                events={showEvents ? (tactical?.events ?? []) : []}
                overlays={tactical?.overlays ?? []}
                focusTarget={focusTarget}
                onSelectPlayer={playerId => setSelectedPlayerId(playerId)}
              />
            </div>

            <Card
              title={t('world.tactical.playersCardTitle', { count: tactical?.players.length ?? 0 })}
              subtitle={getTacticalSourceLabel(tactical?.source, t)}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-[var(--color-text-main)]">
                    <ShieldAlert className="h-3.5 w-3.5 text-[var(--color-warning)]" />
                    {t('world.tactical.combatEvents', { count: tactical?.events.length ?? 0 })}
                  </span>
                  <Button
                    variant={showEvents ? 'primary' : 'secondary'}
                    aria-pressed={showEvents}
                    onClick={() => setShowEvents(v => !v)}
                  >
                    {showEvents ? t('world.common.shown') : t('world.common.hidden')}
                  </Button>
                </div>

                <Input
                  id="tactical-player-search"
                  placeholder={t('world.tactical.searchPlayers')}
                  value={playerSearch}
                  onChange={e => setPlayerSearch(e.target.value)}
                  leftIcon={Search}
                />

                {filteredPlayers.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--color-border)] px-4 py-8 text-center">
                    <Users className="h-6 w-6 text-[var(--color-text-secondary)]" />
                    <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                      {t('world.tactical.noPlayers')}
                    </p>
                  </div>
                ) : (
                  <ul className="max-h-96 divide-y divide-[var(--color-border)] overflow-y-auto rounded-lg border border-[var(--color-border)]">
                    {filteredPlayers.map(player => (
                      <PlayerRow
                        key={player.id}
                        player={player}
                        selected={selectedPlayerId === player.id}
                        onSelect={() => {
                          setSelectedPlayerId(player.id);
                          setFocusTarget({ x: player.x, z: player.z, key: Date.now() });
                        }}
                      />
                    ))}
                  </ul>
                )}

                {selectedPlayer && (
                  <PlayerTelemetryPanel
                    player={selectedPlayer}
                    onFocus={() =>
                      setFocusTarget({
                        x: selectedPlayer.x,
                        z: selectedPlayer.z,
                        key: Date.now(),
                      })
                    }
                    onClose={() => setSelectedPlayerId(null)}
                  />
                )}
              </div>
            </Card>
          </div>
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

function getTacticalSourceLabel(
  source: 'telemetry' | 'adm' | 'none' | undefined,
  t: (
    key:
      'world.tactical.sourceTelemetry' | 'world.tactical.sourceAdm' | 'world.tactical.sourceNone',
  ) => string,
): string {
  if (source === 'telemetry') return t('world.tactical.sourceTelemetry');
  if (source === 'adm') return t('world.tactical.sourceAdm');
  return t('world.tactical.sourceNone');
}

function resolveTacticalPack(
  packs: MapPackManifestDto[],
  tactical: ServerTacticalMapResponseDto | undefined,
  selectedMapId: string | null,
  isPending: boolean,
) {
  const world = tactical?.worldName ?? null;
  const worldKnown = world !== null;
  // A pack of another world must never carry this server's players. Same match as the server.
  const needle = world?.toLowerCase();
  const compatiblePacks = packs.filter(
    pack =>
      needle === undefined ||
      pack.id.toLowerCase() === needle ||
      pack.worldNames.some(n => n.toLowerCase() === needle),
  );
  const matchedPack = tactical?.matchedMapId
    ? packs.find(p => p.id === tactical.matchedMapId)
    : undefined;
  const fallbackPack = worldKnown || isPending ? null : (packs[0] ?? null);
  const activePack =
    compatiblePacks.find(p => p.id === selectedMapId) ??
    matchedPack ??
    (worldKnown ? compatiblePacks[0] : undefined) ??
    fallbackPack;
  return {
    world,
    worldKnown,
    compatiblePacks,
    matchedPack,
    activePack,
    isWorldMismatch: worldKnown && !activePack && packs.length > 0,
  };
}

function PlayerRow({
  player,
  selected,
  onSelect,
}: {
  player: TacticalPlayerDto;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const health =
    player.health != null
      ? ` · ${t('world.map.row.health', { value: Math.round(player.health) })}`
      : '';
  const bleeding = player.bleedingSources
    ? ` · ${t('world.map.row.bleeding', { count: player.bleedingSources })}`
    : '';
  const unconscious = player.unconscious ? ` · ${t('world.map.row.unconscious')}` : '';
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-[var(--color-surface-subtle)] ${
          selected ? 'bg-[var(--color-surface-subtle)]' : ''
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                player.online ? 'bg-[var(--color-success)]' : 'bg-[var(--color-text-muted)]'
              }`}
            />
            <span className="truncate text-sm font-medium text-[var(--color-text-main)]">
              {player.name}
            </span>
          </div>
          <div className="mt-0.5 font-mono text-xs text-[var(--color-text-secondary)] tabular-nums">
            {Math.round(player.x)}, {Math.round(player.z)}
            {health}
            {bleeding}
            {unconscious}
          </div>
          {(player.vehicleType || player.itemInHands) && (
            <div className="mt-0.5 truncate text-xs text-[var(--color-text-secondary)]">
              {[player.vehicleType, player.itemInHands].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>
        <Crosshair className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-secondary)]" />
      </button>
    </li>
  );
}
