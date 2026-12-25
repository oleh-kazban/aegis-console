// @vitest-environment jsdom
import i18n from 'i18next';
import type L from 'leaflet';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeCtx, geo, iconHtml, t, tooltipOf } from '../../__fixtures__/map-context';
import { player } from '../../__fixtures__/world';

import { escapeHtml } from './escape-html';
import { renderEvents } from './event-layer';
import { renderGrid } from './grid-layer';
import { renderLandmarks } from './landmark-layer';
import { renderLoot } from './loot-layer';
import { renderMeasure } from './measure-layer';
import { renderPlayers } from './player-layer';

import '@aegis/module-api/web/testing';

const EVIL = '<img src=x onerror=alert(1)>';

afterEach(() => i18n.changeLanguage('en-US'));

describe('escapeHtml', () => {
  it('escapes ampersand, angle brackets and double quotes', () => {
    expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });
});

describe('renderGrid', () => {
  it('draws a line pair per kilometre inside the world', () => {
    const { ctx, raw } = fakeCtx();
    renderGrid(ctx, geo, true);
    expect(raw.grid.getLayers()).toHaveLength(2 * 15);
  });

  it('clears the grid when hidden', () => {
    const { ctx, raw } = fakeCtx();
    renderGrid(ctx, geo, true);
    renderGrid(ctx, geo, false);
    expect(raw.grid.getLayers()).toHaveLength(0);
  });
});

describe('renderLandmarks', () => {
  const lm = (over = {}) => ({ id: 'l1', name: 'Town', type: 'City', x: 100, z: 100, ...over });

  it('clears and draws nothing for an empty list', () => {
    const { ctx, raw } = fakeCtx();
    renderLandmarks(ctx, geo, [lm()], 0);
    renderLandmarks(ctx, geo, [], 0);
    expect(raw.landmarks.getLayers()).toHaveLength(0);
  });

  it('escapes landmark and native names', () => {
    const { ctx, raw } = fakeCtx();
    renderLandmarks(ctx, geo, [lm({ name: EVIL, nativeName: '<b>x</b>', type: 'Capital' })], 3);
    const html = iconHtml(raw.landmarks.getLayers()[0]);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it.each([
    ['numeric-name unnamed landmark', { name: '123' }],
    ['unnamed office', { id: 'LocalOffice_1' }],
    ['unnamed viewpoint', { id: 'viewpoint_2' }],
  ])('skips a %s', (_, over) => {
    const { ctx, raw } = fakeCtx();
    renderLandmarks(ctx, geo, [lm(over)], 5);
    expect(raw.landmarks.getLayers()).toHaveLength(0);
  });

  it('keeps a numeric name when it has a native name', () => {
    const { ctx, raw } = fakeCtx();
    renderLandmarks(ctx, geo, [lm({ name: '123', nativeName: 'Foo' })], 5);
    expect(raw.landmarks.getLayers()).toHaveLength(1);
  });

  it.each([
    ['Capital', 0, true],
    ['City', 0, true],
    ['Military', 0, true],
    ['Village', 2.4, false],
    ['Village', 2.5, true],
    ['Camp', 2.5, true],
    ['Marine', 2.4, false],
    ['Hill', 3.4, false],
    ['Hill', 3.5, true],
    ['Other', 3.4, false],
    ['Other', 3.5, true],
  ])('%s at zoom %s is visible: %s', (type, zoom, visible) => {
    const { ctx, raw } = fakeCtx();
    renderLandmarks(ctx, geo, [lm({ type })], zoom);
    expect(raw.landmarks.getLayers()).toHaveLength(visible ? 1 : 0);
  });

  it('shows the native name only for capitals and cities from zoom 2.5 when it differs', () => {
    const { ctx, raw } = fakeCtx();
    const native = 'Nativo';
    renderLandmarks(ctx, geo, [lm({ type: 'City', nativeName: native })], 2.4);
    expect(iconHtml(raw.landmarks.getLayers()[0])).not.toContain(native);
    renderLandmarks(ctx, geo, [lm({ type: 'City', nativeName: native })], 2.5);
    expect(iconHtml(raw.landmarks.getLayers()[0])).toContain(native);
    renderLandmarks(ctx, geo, [lm({ type: 'City', nativeName: 'Town' })], 3);
    expect(iconHtml(raw.landmarks.getLayers()[0])).not.toContain('display:block');
  });

  it.each(['Capital', 'City', 'Military', 'Hill', 'Marine', 'Village'])(
    'renders a %s label',
    type => {
      const { ctx, raw } = fakeCtx();
      renderLandmarks(ctx, geo, [lm({ type, name: 'Zed' })], 5);
      expect(iconHtml(raw.landmarks.getLayers()[0])).toContain('Zed');
    },
  );
});

describe('renderLoot', () => {
  const points = [
    { x: 10, z: 20, group: EVIL, usages: ['Farm', '<u>'], categories: [], weight: 3 },
    { x: 30, z: 40, group: 'B', usages: [], categories: [], weight: 1 },
  ];

  it('draws heat points and pins in "both" mode', () => {
    const { ctx, raw, heatmap } = fakeCtx();
    renderLoot(ctx, geo, points, { mode: 'both', t });
    expect(heatmap.setPoints).toHaveBeenCalledWith([
      expect.objectContaining({ weight: 3 }),
      expect.objectContaining({ weight: 1 }),
    ]);
    expect(raw.lootPins.getLayers()).toHaveLength(2);
  });

  it('draws only the heatmap in "heatmap" mode', () => {
    const { ctx, raw, heatmap } = fakeCtx();
    renderLoot(ctx, geo, points, { mode: 'heatmap', t });
    expect(heatmap.setPoints.mock.calls[0][0]).toHaveLength(2);
    expect(raw.lootPins.getLayers()).toHaveLength(0);
  });

  it('draws only pins and empties the heatmap in "pins" mode', () => {
    const { ctx, raw, heatmap } = fakeCtx();
    renderLoot(ctx, geo, points, { mode: 'pins', t });
    expect(heatmap.setPoints).toHaveBeenCalledWith([]);
    expect(raw.lootPins.getLayers()).toHaveLength(2);
  });

  it('escapes the group and usages in the pin tooltip and translates the weight', () => {
    const { ctx, raw } = fakeCtx();
    renderLoot(ctx, geo, points, { mode: 'pins', t });
    const tip = tooltipOf(raw.lootPins.getLayers()[0]);
    expect(tip).not.toContain('<img');
    expect(tip).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(tip).toContain('Farm, &lt;u&gt;');
    expect(tip).toContain('3 pts');
  });

  it('translates the pin tooltip to Ukrainian', async () => {
    await i18n.changeLanguage('uk-UA');
    const { ctx, raw } = fakeCtx();
    renderLoot(ctx, geo, points, { mode: 'pins', t });
    expect(tooltipOf(raw.lootPins.getLayers()[0])).toContain('3 \u0442\u043e\u0447\u043e\u043a');
  });
});

describe('renderEvents', () => {
  const ev = (over = {}) => ({
    id: 'e1',
    type: 'kill' as const,
    timestamp: '10:00:00',
    x: 5,
    z: 6,
    playerName: 'Killer',
    otherPlayerName: 'Victim',
    weapon: 'M4A1',
    distance: 41.6,
    ...over,
  });

  it('draws one marker per event with translated, joined details', () => {
    const { ctx, raw } = fakeCtx();
    renderEvents(ctx, geo, [ev(), ev({ id: 'e2' })], t);
    expect(raw.events.getLayers()).toHaveLength(2);
    expect(tooltipOf(raw.events.getLayers()[0])).toBe(
      '<strong>KILL</strong> — Killer ← Victim · Weapon: M4A1 · 42 m · 10:00:00',
    );
  });

  it('omits missing parts', () => {
    const { ctx, raw } = fakeCtx();
    renderEvents(
      ctx,
      geo,
      [ev({ type: 'death', otherPlayerName: null, weapon: null, distance: null, timestamp: null })],
      t,
    );
    expect(tooltipOf(raw.events.getLayers()[0])).toBe('<strong>DEATH</strong> — Killer');
  });

  it('escapes player names', () => {
    const { ctx, raw } = fakeCtx();
    renderEvents(ctx, geo, [ev({ playerName: EVIL })], t);
    expect(tooltipOf(raw.events.getLayers()[0])).not.toContain('<img');
  });

  it('clears the previous events', () => {
    const { ctx, raw } = fakeCtx();
    renderEvents(ctx, geo, [ev()], t);
    renderEvents(ctx, geo, [], t);
    expect(raw.events.getLayers()).toHaveLength(0);
  });
});

describe('renderPlayers anchor', () => {
  it('centres the dot, not the dot plus label, on the coordinates', () => {
    const { ctx, raw } = fakeCtx();
    renderPlayers(ctx, geo, [player()], { onSelect: () => undefined, t });
    // -6px is half the 12px dot; -50% vertically would include the name label.
    expect(iconHtml(raw.players.getLayers()[0])).toContain('transform:translate(-50%,-6px)');
  });
});

describe('renderMeasure', () => {
  // A path on any other renderer gets its own canvas, which swallows the pointer for tooltips.
  it('draws every point and the line on the shared renderer', () => {
    const { ctx, raw } = fakeCtx();
    renderMeasure(
      ctx,
      geo,
      [
        { x: 0, z: 0 },
        { x: 300, z: 400 },
      ],
      t,
    );
    const paths = raw.measure.getLayers() as L.Path[];
    expect(paths).toHaveLength(3);
    for (const path of paths) expect(path.options.renderer).toBe(ctx.renderer);
  });

  it('draws nothing for no points', () => {
    const { ctx, raw } = fakeCtx();
    renderMeasure(ctx, geo, [{ x: 0, z: 0 }], t);
    renderMeasure(ctx, geo, [], t);
    expect(raw.measure.getLayers()).toHaveLength(0);
  });

  it('draws one marker for one point and no line', () => {
    const { ctx, raw } = fakeCtx();
    renderMeasure(ctx, geo, [{ x: 0, z: 0 }], t);
    expect(raw.measure.getLayers()).toHaveLength(1);
  });

  it('draws two markers and a line labelled in metres under 1 km', () => {
    const { ctx, raw } = fakeCtx();
    renderMeasure(
      ctx,
      geo,
      [
        { x: 0, z: 0 },
        { x: 300, z: 400 },
      ],
      t,
    );
    const layers = raw.measure.getLayers();
    expect(layers).toHaveLength(3);
    expect(tooltipOf(layers[2])).toBe('500 m');
  });

  it('labels a line of 1 km or more in kilometres', () => {
    const { ctx, raw } = fakeCtx();
    renderMeasure(
      ctx,
      geo,
      [
        { x: 0, z: 0 },
        { x: 3000, z: 4000 },
      ],
      t,
    );
    expect(tooltipOf(raw.measure.getLayers()[2])).toBe('5.00 km');
  });
});
