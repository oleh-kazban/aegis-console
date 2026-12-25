import type { TFunction } from 'i18next';
import L from 'leaflet';

import type { TacticalPlayerDto } from '../../../contracts';
import { dayzToLatLng } from '../../dayz-crs';

import { escapeHtml } from './escape-html';
import type { MapContext, MapGeometry } from './types';

export function renderPlayers(
  ctx: MapContext,
  geo: MapGeometry,
  players: TacticalPlayerDto[],
  { onSelect, t }: { onSelect: (playerId: string) => void; t: TFunction<'world'> },
): void {
  const group = ctx.players;
  group.clearLayers();

  for (const player of players) {
    const pos = dayzToLatLng(player.x, player.z, geo.worldSizeMeters, geo.tileSize);
    const fill = getPlayerPinColor(player);
    const ring = player.online
      ? 'color-mix(in srgb, var(--color-success) 35%, transparent)'
      : 'color-mix(in srgb, var(--color-text-muted) 25%, transparent)';
    const headingArrow =
      player.heading !== null
        ? `<div style="position:absolute;top:-7px;left:50%;width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:7px solid var(--color-on-image);transform:translateX(-50%) rotate(${Math.round(player.heading)}deg);transform-origin:50% 13px;"></div>`
        : '';
    const icon = L.divIcon({
      className: 'aegis-map-player',
      // -6px is half the 12px dot, so the dot, not the dot plus label, sits on the position.
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-6px);">
          <div style="position:relative;width:12px;height:12px;border-radius:9999px;background:${fill};border:2px solid var(--color-on-image);box-shadow:0 0 0 4px ${ring},0 2px 6px var(--color-scrim);">${headingArrow}</div>
          <span style="margin-top:3px;padding:1px 5px;border-radius:4px;background:var(--color-scrim);color:var(--color-on-image);font-size:10px;font-weight:600;white-space:nowrap;">${escapeHtml(player.name)}</span>
        </div>`,
      iconSize: [0, 0],
    });

    const marker = L.marker(pos, { icon }).bindTooltip(buildPlayerTooltipHtml(player, t), {
      direction: 'top',
    });
    marker.on('click', () => {
      onSelect(player.id);
    });
    marker.addTo(group);
  }
}

function getPlayerPinColor(player: TacticalPlayerDto): string {
  if (!player.online) return 'var(--color-text-muted)';
  if (player.alive === false) return 'var(--color-danger)';
  if (player.unconscious) return 'var(--color-warning)';
  if (player.inVehicle) return 'var(--color-info)';
  return 'var(--color-success)';
}

function formatActiveTerjeTags(player: TacticalPlayerDto, t: TFunction<'world'>): string[] {
  const x = player.terje;
  if (!x) return [];
  const tags: string[] = [];
  const key = 'playerPanel.afflictions.';
  if (x.mindLevel) tags.push(t(`${key}mind`, { level: x.mindLevel }));
  if (x.painLevel) tags.push(t(`${key}pain`, { level: x.painLevel }));
  if (x.radiationLevel || x.radiationValue) {
    tags.push(
      x.radiationValue
        ? t(`${key}radiationValue`, { level: x.radiationLevel ?? 0, value: x.radiationValue })
        : t(`${key}radiation`, { level: x.radiationLevel ?? 0 }),
    );
  }
  if (x.zVirusLevel) tags.push(t(`${key}zVirus`, { level: x.zVirusLevel }));
  if (x.sepsisLevel) tags.push(t(`${key}sepsis`, { level: x.sepsisLevel }));
  if (x.poisonLevel) tags.push(t(`${key}poison`, { level: x.poisonLevel }));
  if (x.overdoseLevel) tags.push(t(`${key}overdose`, { level: x.overdoseLevel }));
  if (x.influenzaLevel) tags.push(t(`${key}influenza`, { level: x.influenzaLevel }));
  if (x.biohazardLevel) tags.push(t(`${key}biohazard`, { level: x.biohazardLevel }));
  if (x.hematomas) tags.push(t(`${key}hematomas`, { count: x.hematomas }));
  if (x.contusion) tags.push(t(`${key}contusion`));
  return tags;
}

function buildPlayerTooltipHtml(player: TacticalPlayerDto, t: TFunction<'world'>): string {
  const k = 'map.tooltip.';
  const status = t(player.online ? `${k}online` : `${k}lastKnown`);
  const altitude = player.y !== null ? t(`${k}altitude`, { value: Math.round(player.y) }) : null;
  const altSuffix = altitude ? ` · ${altitude}` : '';
  const headingSuffix = player.heading !== null ? ` · ${Math.round(player.heading)}°` : '';
  const vitals = [
    player.health != null ? t(`${k}health`, { value: Math.round(player.health) }) : null,
    player.blood != null ? t(`${k}blood`, { value: Math.round(player.blood) }) : null,
    player.bleedingSources ? t(`${k}bleeding`, { count: player.bleedingSources }) : null,
    player.unconscious ? t(`${k}unconscious`) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const context = [
    player.vehicleType ? escapeHtml(t(`${k}vehicle`, { value: player.vehicleType })) : null,
    player.itemInHands ? escapeHtml(t(`${k}hands`, { value: player.itemInHands })) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const terjeTags = formatActiveTerjeTags(player, t);
  const position = t(`${k}position`, { x: Math.round(player.x), z: Math.round(player.z) });

  return [
    `<strong>${escapeHtml(player.name)}</strong> (${status})`,
    `${escapeHtml(position)}${altSuffix}${headingSuffix}`,
    vitals || null,
    context || null,
    terjeTags.length > 0 ? escapeHtml(t(`${k}terje`, { tags: terjeTags.join(', ') })) : null,
    player.lastSeen ? escapeHtml(t(`${k}seen`, { value: player.lastSeen })) : null,
  ]
    .filter(Boolean)
    .join('<br/>');
}
