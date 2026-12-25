import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { DatabaseInstance } from '@aegis/database';

import { createModuleTestApp, type ModuleTestApp } from '../module-api/__fixtures__/testing';
import { modules } from '../modules.generated';
import {
  insertMod,
  MISSION,
  writeAddon,
  writeFileAt,
} from '../services/modules/__fixtures__/module-server';

const WITH = '11111111-1111-4111-a111-111111111111';
const WITHOUT = '22222222-2222-4222-a222-222222222222';
const AI_LAYERS = ['expansion-patrols', 'expansion-dynamic-gas-ai', 'expansion-roaming'];
const OTHER_LAYERS = ['vanilla-world-events', 'expansion-safezones'];
const serverTacticalMapResponseShape = z.object({
  overlays: z.array(z.object({ id: z.string() })),
});

describe('tactical map layers of modules', () => {
  let kit: ModuleTestApp;
  let install: string;
  // Both servers share the install, mission and profile folders; only their mod lists differ.
  const server = (id: string) => ({ id, installPath: install });
  const layers = async (id: string): Promise<string[]> => {
    const response = await kit.app.inject({
      url: `/api/v1/servers/${id}/modules/world/tactical`,
      headers: kit.authHeader(),
    });
    expect(response.statusCode).toBe(200);
    return serverTacticalMapResponseShape.parse(response.json()).overlays.map(layer => layer.id);
  };

  beforeEach(async () => {
    kit = await createModuleTestApp(...modules);
    install = path.join(kit.dataDir, 'server');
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

    kit.addServer(WITH, install);
    kit.addServer(WITHOUT, install);
    insertMod({ db: kit.db } as DatabaseInstance, WITH, '@Expansion');
  });

  afterEach(() => kit.close());

  const ai = (ids: string[]) => ids.filter(id => AI_LAYERS.includes(id)).sort();
  const ALL_AI = [...AI_LAYERS].sort();

  it('includes the AI layers when Expansion AI is detected', async () => {
    const ids = await layers(WITH);

    expect(ids).toEqual(expect.arrayContaining([...AI_LAYERS, ...OTHER_LAYERS]));
  });

  it('omits only the three AI layers when it is not detected', async () => {
    const ids = await layers(WITHOUT);

    expect(ids).toEqual(expect.arrayContaining(OTHER_LAYERS));
    expect(ai(ids)).toEqual([]);
    expect(ids).toHaveLength((await layers(WITH)).length - AI_LAYERS.length);
  });

  it('omits the AI layers when switched off although detected', async () => {
    kit.app.moduleState.set(server(WITH), 'expansion-ai', 'off');

    expect(ai(await layers(WITH))).toEqual([]);
  });

  it('includes the AI layers when switched on although not detected', async () => {
    kit.app.moduleState.set(server(WITHOUT), 'expansion-ai', 'on');

    expect(ai(await layers(WITHOUT))).toEqual(ALL_AI);
  });

  it('does not leak filtered layers between servers sharing folders, in either order', async () => {
    expect(ai(await layers(WITHOUT))).toEqual([]);
    expect(ai(await layers(WITH))).toEqual(ALL_AI);
    expect(ai(await layers(WITHOUT))).toEqual([]);
  });

  it('applies a state change on the next read', async () => {
    expect(ai(await layers(WITH))).toEqual(ALL_AI);

    kit.app.moduleState.set(server(WITH), 'expansion-ai', 'off');
    expect(ai(await layers(WITH))).toEqual([]);

    kit.app.moduleState.set(server(WITH), 'expansion-ai', 'auto');
    expect(ai(await layers(WITH))).toEqual(ALL_AI);
  });
});
