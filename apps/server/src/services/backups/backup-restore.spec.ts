import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { writeZip } from '../archive/zip-writer';

import { BACKUP_MANIFEST_NAME, type BackupManifest } from './backup-archive';
import { extractRoots, isSafeSegment, readRestorePlan } from './backup-restore';
import { SWAP_DIR } from './file-swap';

const SERVER_ID = '11111111-1111-4111-a111-111111111111';
const MISSION = 'mpmissions/dayz.test';

interface Entry {
  name: string;
  content: string;
}

const CONTENT: Entry[] = [
  { name: 'serverDZ.cfg', content: 'config' },
  { name: `${MISSION}/db/types.xml`, content: '<types/>' },
  { name: 'profiles/a.json', content: '{}' },
];

const describeFile = ({ name, content }: Entry) => ({
  name,
  size: Buffer.byteLength(content),
  sha256: crypto.createHash('sha256').update(content).digest('hex'),
});

describe('restore plan', () => {
  let root: string;
  let install: string;
  let archive: string;

  const server = () => ({
    id: SERVER_ID,
    installPath: install,
    profilePath: 'profiles',
    missionPath: MISSION,
  });
  const manifest = (overrides: object = {}): BackupManifest => ({
    formatVersion: 1,
    serverId: SERVER_ID,
    serverName: 'Test',
    mission: MISSION,
    missions: [MISSION],
    profiles: 'profiles',
    createdAt: '2026-12-27T00:00:00.000Z',
    directories: [MISSION, `${MISSION}/db`, 'profiles', 'profiles/empty'],
    files: CONTENT.map(describeFile),
    ...overrides,
  });
  const pack = async (raw: unknown, entries: Entry[] = CONTENT) => {
    const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
    const handle = await fs.promises.open(archive, 'w');
    await writeZip(
      handle,
      [...entries, { name: BACKUP_MANIFEST_NAME, content: text }].map(entry => ({
        name: entry.name,
        modifiedAt: new Date(),
        chunks: () => [Buffer.from(entry.content)],
      })),
    );
    await handle.close();
  };
  const plan = () => readRestorePlan(archive, server());
  const extract = async () =>
    extractRoots(await plan(), install, new AbortController().signal, () => undefined);
  const refused = (errorCode: string, extra: object = {}) => ({
    statusCode: 422,
    errorCode,
    ...extra,
  });

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-restore-')));
    install = path.join(root, 'server');
    fs.mkdirSync(install);
    archive = path.join(root, 'backup.zip');
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('plans the config, mission and profile roots of a valid backup', async () => {
    await pack(manifest());

    expect((await plan()).roots.map(({ target, staged }) => ({ target, staged }))).toEqual([
      { target: 'serverDZ.cfg', staged: true },
      { target: MISSION, staged: true },
      { target: 'profiles', staged: true },
    ]);
  });

  it('plans the removal of a ban and whitelist file the backup does not hold', async () => {
    fs.writeFileSync(path.join(install, 'ban.txt'), 'x');
    fs.writeFileSync(path.join(install, 'whitelist.txt'), 'x');
    await pack(manifest());

    expect((await plan()).roots.filter(item => !item.staged).map(item => item.target)).toEqual([
      'ban.txt',
      'whitelist.txt',
    ]);
  });

  it('leaves a folder the backup does not hold out of the plan', async () => {
    await pack(manifest({ directories: [MISSION], files: CONTENT.slice(0, 2).map(describeFile) }));

    expect((await plan()).roots.map(item => item.target)).not.toContain('profiles');
  });

  it('unpacks every listed file and empty folder, and nothing else', async () => {
    await pack(manifest(), [
      ...CONTENT,
      { name: '../../evil.txt', content: 'x' },
      { name: 'profiles/unlisted.json', content: 'x' },
    ]);

    await extract();

    const staged = fs
      .readdirSync(path.join(install, SWAP_DIR, 'new'), { recursive: true })
      .map(name => String(name).replace(/\\/g, '/'))
      .sort();
    expect(staged).toEqual(['0', '1', '1/db', '1/db/types.xml', '2', '2/a.json', '2/empty']);
    expect(fs.existsSync(path.join(root, 'evil.txt'))).toBe(false);
  });

  it('refuses a missing archive with 404', async () => {
    await expect(plan()).rejects.toMatchObject({
      statusCode: 404,
      errorCode: 'SERVER_BACKUP_NOT_FOUND',
    });
  });

  it('calls a file that is not a zip damaged', async () => {
    fs.writeFileSync(archive, 'not a zip');
    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_DAMAGED'));
  });

  it('calls an archive without a manifest damaged', async () => {
    const handle = await fs.promises.open(archive, 'w');
    await writeZip(handle, []);
    await handle.close();

    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_DAMAGED'));
  });

  it.each([
    ['declares more than 64 MB', 24, () => 64 * 1024 * 1024 + 1],
    ['is longer than it declares', 24, (value: number) => value - 1],
    ['has a wrong checksum', 16, (value: number) => (value ^ 1) >>> 0],
  ])('calls a backup damaged when its manifest %s', async (_case, offset, change) => {
    await pack(manifest());
    const bytes = fs.readFileSync(archive);
    // The manifest is written last, so it has the last central directory record.
    const at = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + offset;
    bytes.writeUInt32LE(change(bytes.readUInt32LE(at)), at);
    fs.writeFileSync(archive, bytes);

    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_DAMAGED'));
  });

  it('calls an archive with two manifests damaged', async () => {
    await pack(manifest(), [...CONTENT, { name: BACKUP_MANIFEST_NAME, content: '{}' }]);
    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_DAMAGED'));
  });

  it('does not quote the content of a manifest that does not parse', async () => {
    await pack('passwordAdmin = "hunter2"');

    const error = await plan().catch((err: Error) => err);

    expect(error).toMatchObject({ errorCode: 'SERVER_BACKUP_DAMAGED' });
    expect(JSON.stringify([(error as Error).message, error])).not.toContain('hunter2');
  });

  it.each([
    ['is null', null],
    ['has no version', { serverId: SERVER_ID }],
  ])('calls a manifest that %s damaged', async (_case, raw) => {
    await pack(raw);
    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_DAMAGED'));
  });

  it.each([
    ['a missing list of files', { files: undefined }],
    ['a negative size', { files: [{ name: 'serverDZ.cfg', size: -1, sha256: '0'.repeat(64) }] }],
  ])('calls a manifest with %s damaged', async (_case, overrides) => {
    await pack(manifest(overrides));
    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_DAMAGED'));
  });

  it('refuses another format version, whatever else the manifest holds', async () => {
    await pack({ formatVersion: 2 });
    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_UNSUPPORTED_VERSION'));
  });

  it('refuses the backup of another server', async () => {
    await pack(manifest({ serverId: 'other' }));
    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_FOREIGN'));
  });

  it('refuses a backup that uses another profiles folder', async () => {
    await pack(manifest({ profiles: 'other-profiles' }));
    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_PROFILE_MISMATCH'));
  });

  it.each([
    '../evil.txt',
    'profiles/../../evil.txt',
    '/etc/passwd',
    'C:/evil.txt',
    'profiles\\..\\evil.txt',
    'profiles//a',
    'profiles/./a',
    'profiles/a\0b',
    'mods/@x/evil.dll',
    'keys/evil.bikey',
    'DayZServer_x64.exe',
    'mpmissions/other/init.c',
    'profiles',
  ])('refuses a file named %j', async name => {
    await pack(manifest({ files: [describeFile({ name, content: 'x' })] }));
    await expect(plan()).rejects.toMatchObject(
      refused('SERVER_BACKUP_UNSAFE_PATH', { params: { path: name } }),
    );
  });

  it.each(['../outside', 'mods', 'profiles/../..'])('refuses a folder named %j', async name => {
    await pack(manifest({ directories: [name] }));
    await expect(plan()).rejects.toMatchObject(
      refused('SERVER_BACKUP_UNSAFE_PATH', { params: { path: name } }),
    );
  });

  it.each(['..', '../outside', 'mods', 'mpmissions', 'mpmissions/..', 'mpmissions/a/b'])(
    'refuses %j as a mission',
    async name => {
      await pack(manifest({ missions: [name] }));
      await expect(plan()).rejects.toMatchObject(
        refused('SERVER_BACKUP_UNSAFE_PATH', { params: { path: name } }),
      );
    },
  );

  it('accepts the recorded mission outside mpmissions', async () => {
    const files = [{ name: 'custom/init.c', content: 'x' }];
    await pack(
      manifest({
        mission: 'custom',
        missions: ['custom'],
        directories: ['custom'],
        files: files.map(describeFile),
      }),
      files,
    );

    const result = await readRestorePlan(archive, { ...server(), missionPath: 'custom' });

    expect(result.roots.map(item => item.target)).toEqual(['custom']);
  });

  it('refuses roots that contain one another', async () => {
    // The recorded mission lies inside the profiles folder.
    await pack(
      manifest({
        mission: '',
        missions: ['profiles/m'],
        directories: ['profiles', 'profiles/m'],
        files: [],
      }),
    );

    await expect(
      readRestorePlan(archive, { ...server(), missionPath: 'profiles/m' }),
    ).rejects.toMatchObject({ errorCode: 'SERVER_BACKUP_UNSAFE_PATH' });
  });

  it('refuses a root that a link leads out of the install folder', async () => {
    fs.mkdirSync(path.join(root, 'outside'));
    fs.symlinkSync(path.join(root, 'outside'), path.join(install, 'profiles'), 'junction');
    await pack(manifest());

    await expect(plan()).rejects.toMatchObject(
      refused('SERVER_BACKUP_UNSAFE_PATH', { params: { path: 'profiles' } }),
    );
  });

  it('refuses a root that is a link to nothing', async () => {
    fs.symlinkSync(path.join(root, 'gone'), path.join(install, 'profiles'), 'junction');
    await pack(manifest());

    await expect(plan()).rejects.toMatchObject(
      refused('SERVER_BACKUP_UNSAFE_PATH', { params: { path: 'profiles' } }),
    );
  });

  it('keeps a link that stays inside the install folder, by planning its real folder', async () => {
    fs.mkdirSync(path.join(install, 'elsewhere'));
    fs.symlinkSync(path.join(install, 'elsewhere'), path.join(install, 'profiles'), 'junction');
    await pack(manifest());

    expect((await plan()).roots.map(item => item.target)).toContain('elsewhere');
  });

  it.each([
    ['is not in the archive', CONTENT.slice(1)],
    ['is there twice', [...CONTENT, CONTENT[0]]],
    ['has another size', [{ name: 'serverDZ.cfg', content: 'longer text' }, ...CONTENT.slice(1)]],
  ])('calls a backup damaged when a listed file %s', async (_case, entries) => {
    await pack(manifest(), entries);
    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_DAMAGED'));
  });

  it('calls a backup damaged when it lists a file twice', async () => {
    await pack(manifest({ files: [...CONTENT, CONTENT[0]].map(describeFile) }));
    await expect(plan()).rejects.toMatchObject(refused('SERVER_BACKUP_DAMAGED'));
  });

  it('fails the unpacking of a file whose hash differs from the manifest', async () => {
    await pack(manifest(), [{ name: 'serverDZ.cfg', content: 'CONFIG' }, ...CONTENT.slice(1)]);

    await expect(extract()).rejects.toMatchObject({ errorCode: 'SERVER_BACKUP_DAMAGED' });
  });

  it('fails the unpacking of an entry whose checksum is wrong', async () => {
    await pack(manifest());
    const bytes = fs.readFileSync(archive);
    // The CRC in the first central directory record, which is serverDZ.cfg.
    const record = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    bytes.writeUInt32LE((crc32('config') ^ 1) >>> 0, record + 16);
    fs.writeFileSync(archive, bytes);

    await expect(extract()).rejects.toMatchObject({ errorCode: 'SERVER_BACKUP_DAMAGED' });
  });

  it.each(['..', '.', '', 'a/b', 'a\\b', 'a\0'])('never treats %j as one name', segment => {
    expect(isSafeSegment(segment, 'linux')).toBe(false);
  });

  it.each(['a:b', 'name.', 'name ', 'CON', 'nul.txt', 'com1', 'LPT9.log'])(
    'refuses %j on Windows only',
    segment => {
      expect(isSafeSegment(segment, 'win32')).toBe(false);
      expect(isSafeSegment(segment, 'linux')).toBe(true);
    },
  );
});
