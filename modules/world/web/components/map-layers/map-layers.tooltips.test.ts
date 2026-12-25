// @vitest-environment jsdom
import i18n from 'i18next';
import type L from 'leaflet';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MapOverlayLayerDto, TacticalPlayerDto } from '../../../contracts';
import { fakeCtx, geo, iconHtml, t, tooltipOf } from '../../__fixtures__/map-context';
import { player } from '../../__fixtures__/world';

import { renderPlayers } from './player-layer';
import { renderOverlays, renderZones } from './zone-overlay-layer';

import '@aegis/module-api/web/testing';

const EVIL = '<img src=x onerror=alert(1)>';

afterEach(() => i18n.changeLanguage('en-US'));

function drawPlayer(over: Partial<TacticalPlayerDto> = {}, onSelect = vi.fn()) {
  const { ctx, raw } = fakeCtx();
  renderPlayers(ctx, geo, [player(over)], { onSelect, t });
  const marker = raw.players.getLayers()[0];
  return { marker, tip: tooltipOf(marker), html: iconHtml(marker), raw, onSelect };
}

describe('renderPlayers', () => {
  it('escapes a hostile name in the pin label and the tooltip', () => {
    const { tip, html } = drawPlayer({ name: EVIL });
    expect(html).not.toContain('<img');
    expect(tip).not.toContain('<img');
    expect(tip).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('escapes vehicle, item in hands and last seen', () => {
    const { tip } = drawPlayer({ vehicleType: EVIL, itemInHands: EVIL, lastSeen: EVIL });
    expect(tip).not.toContain('<img');
  });

  it('selects the player on marker click', () => {
    const { marker, onSelect } = drawPlayer({ id: 'p9' });
    (marker as L.Marker).fire('click');
    expect(onSelect).toHaveBeenCalledWith('p9');
  });

  it('clears earlier players on redraw', () => {
    const { ctx, raw } = fakeCtx();
    renderPlayers(ctx, geo, [player()], { onSelect: vi.fn(), t });
    renderPlayers(ctx, geo, [], { onSelect: vi.fn(), t });
    expect(raw.players.getLayers()).toHaveLength(0);
  });

  it('shows status, position, altitude, heading and vitals in English', () => {
    const { tip } = drawPlayer({
      x: 1.4,
      z: 2.6,
      y: 10.2,
      heading: 45.4,
      health: 90.2,
      blood: 4000.4,
      bleedingSources: 2,
      unconscious: true,
      vehicleType: 'Truck',
      itemInHands: 'Axe',
      lastSeen: '10:00',
    });
    expect(tip).toBe(
      [
        '<strong>Survivor One</strong> (Online)',
        'Pos: 1, 3 · Alt 10 m · 45°',
        'HP 90 · Blood 4000 · Bleed ×2 · Unconscious',
        'Vehicle: Truck · Hands: Axe',
        'Seen: 10:00',
      ].join('<br/>'),
    );
  });

  it('shows an offline player as last known and omits empty parts', () => {
    const { tip } = drawPlayer({ online: false, y: null, heading: null });
    expect(tip).toBe(
      ['<strong>Survivor One</strong> (Last known)', 'Pos: 1000, 2000'].join('<br/>'),
    );
  });

  it('lists Terje afflictions in the tooltip', () => {
    const { tip } = drawPlayer({
      terje: {
        mindLevel: 1,
        painLevel: 2,
        radiationLevel: 1,
        radiationValue: 5,
        zVirusLevel: 1,
        sepsisLevel: 1,
        poisonLevel: 1,
        overdoseLevel: 1,
        influenzaLevel: 1,
        biohazardLevel: 1,
        hematomas: 3,
        contusion: true,
      },
    });
    expect(tip).toContain(
      'Terje: Mind Lv1, Pain Lv2, Rad Lv1 (5), Z-Virus Lv1, Sepsis Lv1, Poison Lv1, Overdose Lv1, Influenza Lv1, Biohazard Lv1, Hematomas ×3, Contusion',
    );
  });

  it('uses the radiation level form without a radiation value', () => {
    const { tip } = drawPlayer({ terje: { radiationLevel: 2 } });
    expect(tip).toContain('Terje: Rad Lv2');
  });

  it('shows no Terje line for an empty record', () => {
    expect(drawPlayer({ terje: {} }).tip).not.toContain('Terje');
  });

  it('draws a heading arrow only with a heading', () => {
    expect(drawPlayer({ heading: 90 }).html).toContain('rotate(90deg)');
    expect(drawPlayer({ heading: null }).html).not.toContain('rotate(');
  });

  it.each([
    ['offline', { online: false }, '--color-text-muted)'],
    ['dead', { alive: false }, '--color-danger)'],
    ['unconscious', { unconscious: true }, '--color-warning)'],
    ['in a vehicle', { inVehicle: true }, '--color-info)'],
    ['healthy', {}, '--color-success)'],
  ])('colours a %s player', (_, over, color) => {
    expect(drawPlayer(over).html).toContain(`background:var(${color}`);
  });

  it('translates the tooltip to Ukrainian', async () => {
    await i18n.changeLanguage('uk-UA');
    const { ctx, raw } = fakeCtx();
    renderPlayers(ctx, geo, [player()], { onSelect: vi.fn(), t });
    expect(tooltipOf(raw.players.getLayers()[0])).toContain('У мережі');
  });
});

describe('renderZones', () => {
  const zone = { name: EVIL, type: 'gas', x: 100, z: 200, radius: 150.4 };

  it('draws a circle per zone with an escaped name and translated radius', () => {
    const { ctx, raw } = fakeCtx();
    renderZones(ctx, geo, [zone], t);
    const tip = tooltipOf(raw.zones.getLayers()[0]);
    expect(raw.zones.getLayers()).toHaveLength(1);
    expect(tip).toBe('&lt;img src=x onerror=alert(1)&gt; (150 m)');
  });

  it('clears earlier zones', () => {
    const { ctx, raw } = fakeCtx();
    renderZones(ctx, geo, [zone], t);
    renderZones(ctx, geo, [], t);
    expect(raw.zones.getLayers()).toHaveLength(0);
  });
});

describe('renderOverlays', () => {
  const layer = (over: Partial<MapOverlayLayerDto> = {}): MapOverlayLayerDto => ({
    id: 'ai',
    label: 'AI Patrols',
    color: '#ff0000',
    count: 1,
    polylines: [],
    circles: [],
    markers: [],
    ...over,
  });
  const rich = layer({
    circles: [
      {
        id: 'c1',
        label: 'Circle',
        labelKey: 'safeZoneN',
        labelIndex: 2,
        details: EVIL,
        x: 1,
        z: 2,
        radius: 50,
      },
      { id: 'c2', label: 'Plain', color: '#00ff00', x: 3, z: 4, radius: 10 },
    ],
    polylines: [
      {
        id: 'l1',
        label: EVIL,
        details: 'route',
        points: [
          { x: 1, z: 1 },
          { x: 2, z: 2 },
          { x: 3, z: 3 },
        ],
        closed: true,
      },
      {
        id: 'l2',
        label: 'Open',
        points: [
          { x: 1, z: 1 },
          { x: 2, z: 2 },
        ],
      },
      {
        id: 'l3',
        label: 'Tiny closed',
        points: [
          { x: 1, z: 1 },
          { x: 2, z: 2 },
        ],
        closed: true,
      },
    ],
    markers: [{ id: 'm1', label: 'Mark', color: '#0000ff', x: 5, z: 6 }],
  });

  it('draws nothing for a disabled layer', () => {
    const { ctx, raw } = fakeCtx();
    renderOverlays(ctx, geo, [rich], { enabled: { ai: false }, t });
    expect(raw.overlays.getLayers()).toHaveLength(0);
  });

  it('draws circles, polylines with vertex dots, and markers for an enabled layer', () => {
    const { ctx, raw } = fakeCtx();
    renderOverlays(ctx, geo, [rich], { enabled: { ai: true }, t });
    // 2 circles + 3 polylines + (4 + 2 + 2 closed-adjusted) vertex dots + 1 marker
    expect(raw.overlays.getLayers()).toHaveLength(2 + 3 + (4 + 2 + 2) + 1);
  });

  it('translates and escapes tooltips', () => {
    const { ctx, raw } = fakeCtx();
    renderOverlays(ctx, geo, [rich], { enabled: { ai: true }, t });
    const tips = raw.overlays.getLayers().map(tooltipOf);
    expect(tips).toContain('<strong>Safe Zone #2</strong><br/>&lt;img src=x onerror=alert(1)&gt;');
    expect(tips).toContain('<strong>Plain</strong>');
    expect(tips.join('')).not.toContain('<img');
  });

  it('clears earlier overlays on redraw', () => {
    const { ctx, raw } = fakeCtx();
    renderOverlays(ctx, geo, [rich], { enabled: { ai: true }, t });
    renderOverlays(ctx, geo, [rich], { enabled: {}, t });
    expect(raw.overlays.getLayers()).toHaveLength(0);
  });

  it('uses the circle colour over the layer colour', () => {
    const { ctx, raw } = fakeCtx();
    renderOverlays(ctx, geo, [rich], { enabled: { ai: true }, t });
    const colours = raw.overlays.getLayers().map(l => (l as L.Path).options.color);
    expect(colours).toContain('#00ff00');
    expect(colours).toContain('#ff0000');
  });
});
