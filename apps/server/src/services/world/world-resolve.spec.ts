import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { collectAdmSnapshot, setBoundedCache } from './world-adm-tail';
import {
  extractWorldNameFromTemplate,
  resolveServerMissionDir,
  resolveServerProfileDir,
  resolveServerWorldName,
} from './world-tactical.service';

describe('world name and folder resolution', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'aegis-resolve-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    [null, null],
    [undefined, null],
    ['', null],
    ['   ', null],
    ['""', null],
    ['dayzOffline.chernarusplus', 'chernarusplus'],
    ['"dayzOffline.ChernarusPlus"', 'chernarusplus'],
    ['mpmissions\\dayzOffline.enoch', 'enoch'],
    ['mpmissions/custom', 'custom'],
    ['name.', 'name.'],
  ])('extracts the world name from %j as %j', (raw, expected) => {
    expect(extractWorldNameFromTemplate(raw)).toBe(expected);
  });

  it('resolves a relative profile folder below the install path, or null when missing', () => {
    mkdirSync(path.join(root, 'profiles'));
    expect(resolveServerProfileDir({ installPath: root, profilePath: 'profiles' })).toBe(
      path.join(root, 'profiles'),
    );
    expect(resolveServerProfileDir({ installPath: root, profilePath: 'nope' })).toBeNull();
    expect(resolveServerProfileDir({ installPath: root, profilePath: null })).toBeNull();
  });

  it('resolves an absolute profile folder only when it exists', () => {
    const abs = path.join(root, 'abs-profile');
    expect(resolveServerProfileDir({ installPath: root, profilePath: abs })).toBeNull();
    mkdirSync(abs);
    expect(resolveServerProfileDir({ installPath: root, profilePath: abs })).toBe(abs);
  });

  it('resolves the mission folder from a relative, mpmissions-relative or absolute path', () => {
    const mission = path.join(root, 'mpmissions', 'dayzOffline.testmap');
    mkdirSync(mission, { recursive: true });
    const base = { installPath: root };
    expect(resolveServerMissionDir({ ...base, missionPath: 'dayzOffline.testmap' })).toBe(mission);
    expect(
      resolveServerMissionDir({ ...base, missionPath: 'mpmissions/dayzOffline.testmap' }),
    ).toBe(mission);
    expect(resolveServerMissionDir({ ...base, missionPath: mission })).toBe(mission);
  });

  it('falls back to the template in serverDZ.cfg for the mission folder and world name', () => {
    const mission = path.join(root, 'mpmissions', 'dayzOffline.cfgmap');
    mkdirSync(mission, { recursive: true });
    writeFileSync(
      path.join(root, 'serverDZ.cfg'),
      'class Missions { template = "dayzOffline.cfgmap"; };',
    );
    const server = { installPath: root, missionPath: null };

    expect(resolveServerMissionDir(server)).toBe(mission);
    expect(resolveServerWorldName(server)).toBe('cfgmap');
  });

  it('treats an unreadable serverDZ.cfg as missing', () => {
    mkdirSync(path.join(root, 'serverDZ.cfg'));
    const server = { installPath: root, missionPath: null };
    expect(resolveServerMissionDir(server)).toBeNull();
    expect(resolveServerWorldName(server)).toBeNull();
  });

  it('returns null when neither the mission path nor serverDZ.cfg gives a result', () => {
    const server = { installPath: root, missionPath: 'missing' };
    expect(resolveServerMissionDir(server)).toBeNull();
    expect(resolveServerWorldName({ installPath: root, missionPath: null })).toBeNull();

    writeFileSync(path.join(root, 'serverDZ.cfg'), 'hostname = "x";');
    expect(resolveServerMissionDir({ installPath: root, missionPath: null })).toBeNull();
    expect(resolveServerWorldName({ installPath: root, missionPath: null })).toBeNull();

    writeFileSync(path.join(root, 'serverDZ.cfg'), 'template = "dayzOffline.nowhere";');
    expect(resolveServerMissionDir({ installPath: root, missionPath: null })).toBeNull();
  });
});

describe('collectAdmSnapshot edges', () => {
  it('returns an empty snapshot for a missing profile folder or one without ADM files', () => {
    const empty = { players: [], events: [], updatedAt: null };
    expect(collectAdmSnapshot(null, true)).toEqual(empty);
    expect(collectAdmSnapshot(path.join(tmpdir(), 'aegis-does-not-exist-xyz'), true)).toEqual(
      empty,
    );

    const dir = mkdtempSync(path.join(tmpdir(), 'aegis-adm-empty-'));
    try {
      writeFileSync(path.join(dir, 'notes.txt'), 'x');
      mkdirSync(path.join(dir, 'sub.ADM'));
      expect(collectAdmSnapshot(dir, true)).toEqual(empty);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('evicts the oldest entry once a bounded cache holds 32 entries', () => {
    const cache = new Map<string, number>();
    for (let i = 0; i < 32; i++) setBoundedCache(cache, `k${i}`, i);
    setBoundedCache(cache, 'k0', 100); // refresh moves k0 to the newest position
    setBoundedCache(cache, 'new', 1);

    expect(cache.size).toBe(32);
    expect(cache.has('k1')).toBe(false);
    expect(cache.get('k0')).toBe(100);
    expect(cache.get('new')).toBe(1);
  });
});
