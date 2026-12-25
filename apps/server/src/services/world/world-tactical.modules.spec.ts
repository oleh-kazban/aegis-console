import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type DatabaseInstance, initDatabase } from '@aegis/database';

import { modules } from '../../modules.generated';
import {
  insertMod,
  insertServer,
  MISSION,
  writeAddon,
  writeFileAt,
} from '../modules/__fixtures__/module-server';
import { ModuleStateService } from '../modules/module-state.service';

import { MapPackService } from './map-pack.service';
import { WorldTacticalService } from './world-tactical.service';

const WITH = '11111111-1111-4111-a111-111111111111';
const WITHOUT = '22222222-2222-4222-a222-222222222222';
const AI_LAYERS = ['expansion-patrols', 'expansion-dynamic-gas-ai', 'expansion-roaming'];
const OTHER_LAYERS = ['vanilla-world-events', 'expansion-safezones'];

describe('tactical map layers of modules', () => {
  let root: string;
  let install: string;
  let db: DatabaseInstance;
  let moduleState: ModuleStateService;
  let service: WorldTacticalService;
  // Both servers share the install, mission and profile folders; only their mod lists differ.
  const server = (id: string) => ({ id, installPath: install });
  const layers = (id: string) => service.getServerTacticalState(id).overlays.map(layer => layer.id);

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'aegis-tactical-modules-'));
    install = path.join(root, 'server');
    const mission = `mpmissions/${MISSION}`;
    writeAddon(install, '@Expansion');
    writeFileAt(
      install,
      `${mission}/cfgeventspawns.xml`,
      '<e><event name="StaticTrain"><pos x="500" z="600"/></event>' +
        '<event name="StaticContaminatedArea"><pos x="900" z="900"/></event></e>',
    );
    writeFileAt(
      install,
      `${mission}/expansion/settings/AIPatrolSettings.json`,
      JSON.stringify({
        Patrols: [
          {
            Name: 'P',
            Waypoints: [
              [100, 0, 100],
              [200, 0, 200],
            ],
          },
          { Name: 'Hazmat', ObjectClassName: 'ContaminatedArea_Dynamic' },
        ],
      }),
    );
    writeFileAt(
      install,
      `${mission}/expansion/settings/AILocationSettings.json`,
      JSON.stringify({ RoamingLocations: [{ Name: 'R', Position: [300, 0, 300], Radius: 50 }] }),
    );
    writeFileAt(
      install,
      `${mission}/expansion/settings/SafeZoneSettings.json`,
      JSON.stringify({ CircleZones: [{ Center: [400, 0, 400], Radius: 30 }] }),
    );

    db = initDatabase({ dbPath: ':memory:' });
    insertServer(db, WITH, install);
    insertServer(db, WITHOUT, install);
    insertMod(db, WITH, '@Expansion');
    moduleState = new ModuleStateService(
      db.db,
      modules.map(m => m.manifest),
    );
    service = new WorldTacticalService(
      db.db,
      new MapPackService(path.join(root, 'maps')),
      moduleState,
    );
  });

  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  const ai = (ids: string[]) => ids.filter(id => AI_LAYERS.includes(id)).sort();
  const ALL_AI = [...AI_LAYERS].sort();

  it('includes the AI layers when Expansion AI is detected', () => {
    const ids = layers(WITH);

    expect(ids).toEqual(expect.arrayContaining([...AI_LAYERS, ...OTHER_LAYERS]));
  });

  it('omits only the three AI layers when it is not detected', () => {
    const ids = layers(WITHOUT);

    expect(ids).toEqual(expect.arrayContaining(OTHER_LAYERS));
    expect(ai(ids)).toEqual([]);
    expect(ids).toHaveLength(layers(WITH).length - AI_LAYERS.length);
  });

  it('omits the AI layers when switched off although detected', () => {
    moduleState.set(server(WITH), 'expansion-ai', 'off');

    expect(ai(layers(WITH))).toEqual([]);
  });

  it('includes the AI layers when switched on although not detected', () => {
    moduleState.set(server(WITHOUT), 'expansion-ai', 'on');

    expect(ai(layers(WITHOUT))).toEqual(ALL_AI);
  });

  it('does not leak filtered layers between servers sharing folders, in either order', () => {
    expect(ai(layers(WITHOUT))).toEqual([]);
    expect(ai(layers(WITH))).toEqual(ALL_AI);
    expect(ai(layers(WITHOUT))).toEqual([]);
  });

  it('applies a state change on the next read', () => {
    expect(ai(layers(WITH))).toEqual(ALL_AI);

    moduleState.set(server(WITH), 'expansion-ai', 'off');
    expect(ai(layers(WITH))).toEqual([]);

    moduleState.set(server(WITH), 'expansion-ai', 'auto');
    expect(ai(layers(WITH))).toEqual(ALL_AI);
  });
});
