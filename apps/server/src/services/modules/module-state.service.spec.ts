import { eq } from 'drizzle-orm';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  type DatabaseInstance,
  initDatabase,
  serverModuleSettings,
  servers,
} from '@aegis/database';
import type { ModuleManifest } from '@aegis/module-api';

import { insertMod, insertServer, writeAddon } from './__fixtures__/module-server';
import { ModuleStateService } from './module-state.service';

const A = '11111111-1111-4111-a111-111111111111';
const B = '22222222-2222-4222-a222-222222222222';
const AI: ModuleManifest = {
  id: 'expansion-ai',
  name: { 'en-US': 'Expansion AI', 'uk-UA': 'Expansion AI' },
  requires: { addons: ['ai_scripts.pbo'] },
  mapLayerIds: ['expansion-patrols', 'expansion-roaming'],
};

describe('ModuleStateService', () => {
  let install: string;
  let db: DatabaseInstance;
  let service: ModuleStateService;
  const a = () => ({ id: A, installPath: install });
  const b = () => ({ id: B, installPath: install });
  const rows = () => db.db.select().from(serverModuleSettings).all();
  const item = (state: string, detected: boolean, active: boolean) => ({
    id: 'expansion-ai',
    state,
    detected,
    active,
  });

  beforeEach(() => {
    install = mkdtempSync(path.join(tmpdir(), 'aegis-state-'));
    writeAddon(install, '@Expansion');
    db = initDatabase({ dbPath: ':memory:' });
    insertServer(db, A, install);
    insertServer(db, B, install);
    insertMod(db, A, '@Expansion');
    service = new ModuleStateService(db.db, [AI]);
  });

  afterEach(() => {
    db.close();
    rmSync(install, { recursive: true, force: true });
  });

  it('is auto and follows detection when nothing is stored', () => {
    expect(service.list(a())).toEqual([item('auto', true, true)]);
    expect(service.list(b())).toEqual([item('auto', false, false)]);
    expect(service.isActive(a(), 'expansion-ai')).toBe(true);
    expect(service.isActive(b(), 'expansion-ai')).toBe(false);
  });

  it('is inactive when off although detected, and hides the module layers', () => {
    expect(service.set(a(), 'expansion-ai', 'off')).toEqual(item('off', true, false));

    expect(service.isActive(a(), 'expansion-ai')).toBe(false);
    expect([...service.inactiveMapLayerIds(a())]).toEqual(AI.mapLayerIds);
  });

  it('is active when on although not detected, and hides nothing', () => {
    expect(service.set(b(), 'expansion-ai', 'on')).toEqual(item('on', false, true));

    expect(service.isActive(b(), 'expansion-ai')).toBe(true);
    expect([...service.inactiveMapLayerIds(b())]).toEqual([]);
  });

  it('replaces a stored state and removes it on auto', () => {
    service.set(a(), 'expansion-ai', 'off');
    service.set(a(), 'expansion-ai', 'off');
    service.set(a(), 'expansion-ai', 'on');
    expect(rows()).toEqual([{ serverId: A, moduleId: 'expansion-ai', state: 'on' }]);

    expect(service.set(a(), 'expansion-ai', 'auto')).toEqual(item('auto', true, true));
    expect(rows()).toEqual([]);
  });

  it('keeps the state of one server from the other, in either read order', () => {
    service.set(a(), 'expansion-ai', 'off');
    service.set(b(), 'expansion-ai', 'on');

    expect([service.list(a()), service.list(b())]).toEqual([
      [item('off', true, false)],
      [item('on', false, true)],
    ]);
    expect([service.list(b()), service.list(a())]).toEqual([
      [item('on', false, true)],
      [item('off', true, false)],
    ]);

    service.set(b(), 'expansion-ai', 'auto');
    expect(service.list(a())).toEqual([item('off', true, false)]);
  });

  it('reflects a mod change on the next read', () => {
    expect(service.isActive(b(), 'expansion-ai')).toBe(false);

    insertMod(db, B, '@Expansion');

    expect(service.isActive(b(), 'expansion-ai')).toBe(true);
  });

  it('stores nothing for a module that is not in the build', () => {
    expect(service.set(a(), 'unknown', 'on')).toBeNull();
    expect(service.has('unknown')).toBe(false);
    expect(service.isActive(a(), 'unknown')).toBe(false);
    expect(rows()).toEqual([]);
  });

  it('ignores a stored state of a removed module and applies it when the module returns', () => {
    service.set(a(), 'expansion-ai', 'off');

    const without = new ModuleStateService(db.db, []);
    expect(without.list(a())).toEqual([]);
    expect(without.isActive(a(), 'expansion-ai')).toBe(false);

    expect(new ModuleStateService(db.db, [AI]).list(a())).toEqual([item('off', true, false)]);
  });

  it('drops the states of a deleted server and keeps those of the others', () => {
    service.set(a(), 'expansion-ai', 'off');
    service.set(b(), 'expansion-ai', 'on');

    db.db.delete(servers).where(eq(servers.id, A)).run();

    expect(rows()).toEqual([{ serverId: B, moduleId: 'expansion-ai', state: 'on' }]);
  });
});
