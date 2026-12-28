import { zipSync } from 'fflate';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { extractTarGzSafely, extractZipSafely, installSteamCmd } from './steam-install.service';

function tarEntry(name: string, type: string, content = '', linkName = ''): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100, 'ascii');
  header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
  header.write(type, 156, 'ascii');
  header.write(linkName, 157, 100, 'utf8');
  header.write('        ', 148, 'ascii');
  let sum = 0;
  for (const b of header) sum += b;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  const body = Buffer.alloc(Math.ceil(content.length / 512) * 512);
  body.write(content, 'utf8');
  return Buffer.concat([header, body]);
}

function tarGz(...entries: Buffer[]): Uint8Array {
  return zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));
}

function okFetch(bytes: Uint8Array) {
  return async () => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  });
}

describe('steam-install.service', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-steam-install-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects zip-slip traversal entries', () => {
    const malicious = zipSync({
      '../escape.exe': new Uint8Array([1, 2, 3]),
    });
    const dest = path.join(tmpDir, 'out');
    fs.mkdirSync(dest, { recursive: true });

    expect(() => extractZipSafely(malicious, dest)).toThrow(/traversal/i);
  });

  it('downloads and extracts Windows steamcmd.zip atomically into targetDir', async () => {
    const archive = zipSync({
      'steamcmd.exe': new Uint8Array([0x4d, 0x5a, 0x90, 0x00]),
    });
    const targetDir = path.join(tmpDir, 'steamcmd');

    const installedPath = await installSteamCmd({
      targetDir,
      platform: 'win32',
      fetchFn: async () => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        arrayBuffer: async () =>
          archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength),
      }),
    });

    expect(installedPath).toBe(path.join(targetDir, 'steamcmd.exe'));
    expect(fs.existsSync(installedPath)).toBe(true);
  });

  it('fails with STEAMCMD_INSTALL_FAILED when archive omits expected binary', async () => {
    const archive = zipSync({
      'readme.txt': new Uint8Array([0x68, 0x69]),
    });
    const targetDir = path.join(tmpDir, 'steamcmd');

    await expect(
      installSteamCmd({
        targetDir,
        platform: 'win32',
        fetchFn: async () => ({
          ok: true,
          status: 200,
          statusText: 'OK',
          arrayBuffer: async () =>
            archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength),
        }),
      }),
    ).rejects.toMatchObject({
      errorCode: 'STEAMCMD_INSTALL_FAILED',
    });
    expect(fs.existsSync(targetDir)).toBe(false);
  });

  describe('extractZipSafely rejections', () => {
    it.each([
      ['backslash traversal', '..\\escape.exe', /traversal/i],
      ['nested backslash traversal', 'a\\..\\..\\escape.exe', /traversal/i],
      ['absolute path', '/abs/escape.exe', /unsafe/i],
      ['NUL byte', 'ev\0il.exe', /unsafe/i],
    ])('rejects %s', (_label, name, message) => {
      const dest = path.join(tmpDir, 'out');
      fs.mkdirSync(dest, { recursive: true });
      const archive = zipSync({ [name]: new Uint8Array([1]) });

      expect(() => extractZipSafely(archive, dest)).toThrow(message);
      expect(fs.readdirSync(dest)).toEqual([]);
    });
  });

  describe('extractTarGzSafely', () => {
    let dest: string;

    beforeEach(() => {
      dest = path.join(tmpDir, 'out');
      fs.mkdirSync(dest, { recursive: true });
    });

    it('extracts files and nested directories into the destination only', () => {
      extractTarGzSafely(
        tarGz(
          tarEntry('steamcmd.sh', '0', 'echo hi'),
          tarEntry('linux32/', '5'),
          tarEntry('linux32/steamcmd', '0', 'bin'),
        ),
        dest,
      );

      expect(fs.readFileSync(path.join(dest, 'steamcmd.sh'), 'utf8')).toBe('echo hi');
      expect(fs.readFileSync(path.join(dest, 'linux32', 'steamcmd'), 'utf8')).toBe('bin');
      expect(fs.readdirSync(tmpDir)).toEqual(['out']);
    });

    it.each([
      ['dot-dot traversal', tarEntry('../escape.sh', '0', 'x'), /traversal/i],
      ['nested traversal', tarEntry('a/../../escape.sh', '0', 'x'), /traversal/i],
      ['absolute path', tarEntry('/abs/escape.sh', '0', 'x'), /unsafe/i],
      ['symlink entry', tarEntry('link', '2', '', '/etc/passwd'), /Unsupported tar entry/i],
      ['hardlink entry', tarEntry('hard', '1', '', 'steamcmd.sh'), /Unsupported tar entry/i],
      ['character device entry', tarEntry('dev', '3'), /Unsupported tar entry/i],
      ['block device entry', tarEntry('blk', '4'), /Unsupported tar entry/i],
      ['FIFO entry', tarEntry('fifo', '6'), /Unsupported tar entry/i],
    ])('rejects %s', (_label, entry, message) => {
      expect(() => extractTarGzSafely(tarGz(entry), dest)).toThrow(message);
      expect(fs.existsSync(path.join(tmpDir, 'escape.sh'))).toBe(false);
    });

    it('rejects an entry name with a NUL followed by more bytes as corrupted', () => {
      expect(() =>
        extractTarGzSafely(tarGz(tarEntry('ok\0../../escape.sh', '0', 'x')), dest),
      ).toThrow(/Corrupted SteamCMD tar archive/);
      expect(fs.readdirSync(dest)).toEqual([]);
      expect(fs.existsSync(path.join(tmpDir, 'escape.sh'))).toBe(false);
    });

    it('rejects a prefix with a NUL followed by more bytes as corrupted', () => {
      const entry = tarEntry('a.txt', '0', 'x');
      entry.write('pre\0fix', 345, 'utf8');
      expect(() => extractTarGzSafely(tarGz(entry), dest)).toThrow(
        /Corrupted SteamCMD tar archive/,
      );
      expect(fs.readdirSync(dest)).toEqual([]);
    });

    it.each([
      ['a size that runs past the end of the archive', '77777777777'],
      ['a size that is not an octal number', 'zzzzzzzzzzz'],
    ])('rejects an entry with %s as corrupted', (_label, sizeField) => {
      const entry = tarEntry('a.txt', '0', 'x');
      entry.write(`${sizeField}\0`, 124, 'ascii');

      expect(() => extractTarGzSafely(tarGz(entry), dest)).toThrow(
        /Corrupted SteamCMD tar archive/,
      );
      expect(fs.readdirSync(dest)).toEqual([]);
    });

    it('still extracts a normal NUL-padded name and prefix', () => {
      const entry = tarEntry('a.txt', '0', 'x');
      entry.write('pre', 345, 'utf8');
      extractTarGzSafely(tarGz(entry), dest);
      expect(fs.readFileSync(path.join(dest, 'pre', 'a.txt'), 'utf8')).toBe('x');
    });

    // Directory entries count toward the limit but write nothing, which keeps these cases fast.
    const dirEntries = (n: number) => Array.from({ length: n }, (_, i) => tarEntry(`d${i}`, '5'));

    it('rejects a tar.gz with more than 10000 entries before writing the entry over the limit', () => {
      const archive = tarGz(...dirEntries(10_000), tarEntry('late.txt', '0', 'x'));

      expect(() => extractTarGzSafely(archive, dest)).toThrow(
        expect.objectContaining({ statusCode: 502, errorCode: 'STEAMCMD_INSTALL_FAILED' }),
      );
      expect(fs.existsSync(path.join(dest, 'late.txt'))).toBe(false);
    });

    it('accepts a tar.gz with exactly 10000 entries', () => {
      const archive = tarGz(...dirEntries(9_999), tarEntry('last.txt', '0', 'x'));

      extractTarGzSafely(archive, dest);

      expect(fs.existsSync(path.join(dest, 'last.txt'))).toBe(true);
    });

    it('rejects a tar.gz whose decompressed size exceeds 256 MiB before writing', () => {
      const archive = zlib.gzipSync(Buffer.alloc(256 * 1024 * 1024 + 1024));
      expect(() => extractTarGzSafely(archive, dest)).toThrow(
        expect.objectContaining({ statusCode: 502, errorCode: 'STEAMCMD_INSTALL_FAILED' }),
      );
      expect(fs.readdirSync(dest)).toEqual([]);
    }, 30_000);

    it('keeps the "Failed to extract" error for a corrupt gzip', async () => {
      await expect(
        installSteamCmd({
          targetDir: path.join(tmpDir, 'steamcmd'),
          platform: 'linux',
          fetchFn: okFetch(new Uint8Array([1, 2, 3, 4, 5])),
        }),
      ).rejects.toThrow(/Failed to extract/);
    });

    it.each([
      'a:stream',
      'C:evil.txt',
      'CON',
      'prn.txt',
      'AUX',
      'NUL',
      'COM1',
      'lpt9.log',
      'x/Con/y.txt',
    ])('rejects win32-unsafe tar entry %s on win32', name => {
      expect(() => extractTarGzSafely(tarGz(tarEntry(name, '0', 'x')), dest, 'win32')).toThrow(
        /unsafe entry path/i,
      );
      expect(fs.readdirSync(dest)).toEqual([]);
    });

    it.skipIf(process.platform !== 'win32')(
      'accepts ordinary win32 tar names such as console.txt, icon and commander/a.txt',
      () => {
        extractTarGzSafely(
          tarGz(
            tarEntry('console.txt', '0', 'x'),
            tarEntry('icon', '0', 'x'),
            tarEntry('commander/a.txt', '0', 'x'),
          ),
          dest,
          'win32',
        );
        expect(fs.existsSync(path.join(dest, 'console.txt'))).toBe(true);
        expect(fs.existsSync(path.join(dest, 'icon'))).toBe(true);
        expect(fs.existsSync(path.join(dest, 'commander', 'a.txt'))).toBe(true);
      },
    );

    it.skipIf(process.platform === 'win32')(
      'does not apply the colon check on non-win32 platforms',
      () => {
        extractTarGzSafely(tarGz(tarEntry('a:stream', '0', 'x')), dest, 'linux');
        expect(fs.readFileSync(path.join(dest, 'a:stream'), 'utf8')).toBe('x');
      },
    );
  });

  describe('extractZipSafely archive limits and win32 names', () => {
    let dest: string;

    beforeEach(() => {
      dest = path.join(tmpDir, 'out');
      fs.mkdirSync(dest, { recursive: true });
    });

    /** Rewrites the declared uncompressed size of every central-directory record. */
    function declareSize(zip: Uint8Array, size: number): Uint8Array {
      const copy = Uint8Array.from(zip);
      const view = new DataView(copy.buffer);
      for (let i = 0; i + 46 <= copy.length; i++) {
        if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, size, true);
      }
      return copy;
    }

    it('rejects entries whose summed declared size exceeds 256 MiB', () => {
      const archive = declareSize(
        zipSync({
          'a.bin': [new Uint8Array(4), { level: 0 }],
          'b.bin': [new Uint8Array(4), { level: 0 }],
        }),
        129 * 1024 * 1024,
      );
      expect(() => extractZipSafely(archive, dest)).toThrow(
        expect.objectContaining({ statusCode: 502, errorCode: 'STEAMCMD_INSTALL_FAILED' }),
      );
      expect(fs.readdirSync(dest)).toEqual([]);
    });

    it('rejects an archive with more than 10000 entries', () => {
      const files: Record<string, Uint8Array> = {};
      for (let i = 0; i < 10_001; i++) files[`f${i}`] = new Uint8Array(0);
      expect(() => extractZipSafely(zipSync(files), dest)).toThrow(
        expect.objectContaining({ statusCode: 502, errorCode: 'STEAMCMD_INSTALL_FAILED' }),
      );
      expect(fs.readdirSync(dest)).toEqual([]);
    });

    it.each([
      'a:stream',
      'C:evil.txt',
      'CON',
      'prn.txt',
      'AUX',
      'NUL',
      'COM1',
      'lpt9.log',
      'x/Con/y.txt',
    ])('rejects win32-unsafe zip entry %s on win32', name => {
      const archive = zipSync({ [name]: new Uint8Array([1]) });
      expect(() => extractZipSafely(archive, dest, 'win32')).toThrow(/unsafe entry path/i);
      expect(fs.readdirSync(dest)).toEqual([]);
    });

    it.skipIf(process.platform !== 'win32')(
      'accepts ordinary win32 zip names such as console.txt, icon and commander/a.txt',
      () => {
        const archive = zipSync({
          'console.txt': new Uint8Array([1]),
          icon: new Uint8Array([1]),
          'commander/a.txt': new Uint8Array([1]),
        });
        extractZipSafely(archive, dest, 'win32');
        expect(fs.existsSync(path.join(dest, 'commander', 'a.txt'))).toBe(true);
        expect(fs.existsSync(path.join(dest, 'console.txt'))).toBe(true);
        expect(fs.existsSync(path.join(dest, 'icon'))).toBe(true);
      },
    );

    it.skipIf(process.platform === 'win32')(
      'does not apply the colon check on non-win32 platforms',
      () => {
        extractZipSafely(zipSync({ 'a:stream': new Uint8Array([1]) }), dest, 'linux');
        expect(fs.existsSync(path.join(dest, 'a:stream'))).toBe(true);
      },
    );
  });

  describe('containment check behind the name checks', () => {
    // The linux name rules skip the drive-letter check, so a Windows host must still refuse the escape.
    it.runIf(process.platform === 'win32')(
      'refuses a drive-relative zip entry that resolves outside the destination',
      () => {
        const dest = path.join(tmpDir, 'out');
        fs.mkdirSync(dest, { recursive: true });
        const archive = zipSync({ 'C:evil.txt': new Uint8Array([1]) });

        expect(() => extractZipSafely(archive, dest, 'linux')).toThrow(
          /escapes target directory: 'C:evil\.txt'/,
        );
        expect(fs.readdirSync(dest)).toEqual([]);
      },
    );
  });

  describe('installSteamCmd download and platform guards', () => {
    const targetDir = () => path.join(tmpDir, 'steamcmd');

    it('refuses a host that is neither Windows nor Linux without downloading', async () => {
      const fetchFn = vi.fn();

      await expect(
        installSteamCmd({ targetDir: targetDir(), platform: 'darwin', fetchFn }),
      ).rejects.toMatchObject({
        statusCode: 400,
        errorCode: 'STEAMCMD_INSTALL_FAILED',
        message: expect.stringContaining('current host: darwin'),
      });
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('reports the HTTP status when the download is refused and changes nothing', async () => {
      const fetchFn = async () => ({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        arrayBuffer: async () => new ArrayBuffer(0),
      });

      await expect(
        installSteamCmd({ targetDir: targetDir(), platform: 'win32', fetchFn }),
      ).rejects.toMatchObject({
        statusCode: 502,
        errorCode: 'STEAMCMD_INSTALL_FAILED',
        message: 'Failed to download SteamCMD archive (HTTP 503 Service Unavailable).',
      });
      expect(fs.readdirSync(tmpDir)).toEqual([]);
    });

    it('reports a network failure of the download', async () => {
      const fetchFn = async () => {
        throw new Error('getaddrinfo ENOTFOUND');
      };

      await expect(
        installSteamCmd({ targetDir: targetDir(), platform: 'win32', fetchFn }),
      ).rejects.toMatchObject({
        statusCode: 502,
        errorCode: 'STEAMCMD_INSTALL_FAILED',
        message: 'Failed to download SteamCMD archive: getaddrinfo ENOTFOUND',
      });
    });

    it('rejects an empty download', async () => {
      await expect(
        installSteamCmd({
          targetDir: targetDir(),
          platform: 'win32',
          fetchFn: okFetch(new Uint8Array(0)),
        }),
      ).rejects.toMatchObject({
        errorCode: 'STEAMCMD_INSTALL_FAILED',
        message: expect.stringContaining('0 bytes'),
      });
    });

    it('replaces an existing target directory with the new install', async () => {
      fs.mkdirSync(targetDir());
      fs.writeFileSync(path.join(targetDir(), 'old.txt'), 'previous');
      const archive = zipSync({ 'steamcmd.exe': new Uint8Array([0x4d, 0x5a]) });

      await installSteamCmd({
        targetDir: targetDir(),
        platform: 'win32',
        fetchFn: okFetch(archive),
      });

      expect(fs.readdirSync(targetDir())).toEqual(['steamcmd.exe']);
      expect(fs.readdirSync(tmpDir)).toEqual(['steamcmd']);
    });
  });

  describe('installSteamCmd failure isolation', () => {
    it.each([
      ['traversal', tarEntry('../escape.sh', '0', 'x')],
      ['symlink', tarEntry('steamcmd.sh', '2', '', '/etc/passwd')],
      ['hardlink', tarEntry('steamcmd.sh', '1', '', 'other')],
      ['device', tarEntry('steamcmd.sh', '3')],
    ])(
      'keeps the previous target and leaves no staging dir when the archive has a %s entry',
      async (_label, entry) => {
        const targetDir = path.join(tmpDir, 'steamcmd');
        fs.mkdirSync(targetDir);
        fs.writeFileSync(path.join(targetDir, 'old.txt'), 'previous');

        await expect(
          installSteamCmd({ targetDir, platform: 'linux', fetchFn: okFetch(tarGz(entry)) }),
        ).rejects.toMatchObject({ errorCode: 'STEAMCMD_INSTALL_FAILED' });

        expect(fs.readdirSync(tmpDir)).toEqual(['steamcmd']);
        expect(fs.readFileSync(path.join(targetDir, 'old.txt'), 'utf8')).toBe('previous');
      },
    );

    // Containment checks use host path semantics, so a linux archive only installs on a non-win32 host.
    it.skipIf(process.platform === 'win32')(
      'installs a linux tar.gz archive and returns steamcmd.sh',
      async () => {
        const targetDir = path.join(tmpDir, 'steamcmd');

        const installed = await installSteamCmd({
          targetDir,
          platform: 'linux',
          fetchFn: okFetch(tarGz(tarEntry('steamcmd.sh', '0', '#!/bin/sh'))),
        });

        expect(installed).toBe(path.join(targetDir, 'steamcmd.sh'));
        expect(fs.readdirSync(tmpDir)).toEqual(['steamcmd']);
      },
    );

    it('rejects a download over the 50 MiB cap and changes nothing', async () => {
      const targetDir = path.join(tmpDir, 'steamcmd');
      const oversized = new Uint8Array(50 * 1024 * 1024 + 1);

      await expect(
        installSteamCmd({ targetDir, platform: 'linux', fetchFn: okFetch(oversized) }),
      ).rejects.toMatchObject({ errorCode: 'STEAMCMD_INSTALL_FAILED' });

      expect(fs.readdirSync(tmpDir)).toEqual([]);
    });

    it('accepts a download of exactly 50 MiB at the size check', async () => {
      const atCap = new Uint8Array(50 * 1024 * 1024);

      await expect(
        installSteamCmd({
          targetDir: path.join(tmpDir, 'steamcmd'),
          platform: 'linux',
          fetchFn: okFetch(atCap),
        }),
      ).rejects.toThrow(/Failed to extract/);
    });
  });

  describe('installSteamCmd directory swap', () => {
    const archive = zipSync({ 'steamcmd.exe': new Uint8Array([0x4d, 0x5a]) });
    const targetDir = () => path.join(tmpDir, 'steamcmd');
    const seedOld = () => {
      fs.mkdirSync(targetDir());
      fs.writeFileSync(path.join(targetDir(), 'old.txt'), 'previous');
    };
    const install = (isBusy?: () => boolean) =>
      installSteamCmd({
        targetDir: targetDir(),
        platform: 'win32',
        fetchFn: okFetch(archive),
        isBusy,
      });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('moves the old target aside, renames staging in, then deletes the old one', async () => {
      seedOld();
      const renames: [string, string][] = [];
      const real = fs.renameSync.bind(fs);
      vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        renames.push([String(from), String(to)]);
        real(from, to);
      });

      await install();

      expect(renames).toHaveLength(2);
      expect(renames[0][0]).toBe(targetDir());
      expect(renames[0][1]).toMatch(/steamcmd\.old-/);
      expect(renames[1][0]).toMatch(/\.steamcmd-staging-/);
      expect(renames[1][1]).toBe(targetDir());
      expect(fs.readdirSync(targetDir())).toEqual(['steamcmd.exe']);
      expect(fs.readdirSync(tmpDir)).toEqual(['steamcmd']);
    });

    it('still installs when deleting the old aside directory fails with EBUSY', async () => {
      seedOld();
      const real = fs.rmSync.bind(fs);
      vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
        if (String(target).includes('.old-')) {
          throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
        }
        real(target, options);
      });

      const binary = await install();

      expect(binary).toBe(path.join(targetDir(), 'steamcmd.exe'));
      expect(fs.existsSync(binary)).toBe(true);
      expect(fs.existsSync(path.join(targetDir(), 'old.txt'))).toBe(false);
    });

    it('restores the old target and surfaces the error when the second rename fails', async () => {
      seedOld();
      const real = fs.renameSync.bind(fs);
      vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        if (String(from).includes('.steamcmd-staging-')) throw new Error('rename boom');
        real(from, to);
      });

      await expect(install()).rejects.toThrow(/rename boom/);

      expect(fs.readFileSync(path.join(targetDir(), 'old.txt'), 'utf8')).toBe('previous');
      expect(fs.readdirSync(tmpDir)).toEqual(['steamcmd']);
    });

    it('refuses with 409 TASK_CONCURRENCY_CONFLICT when isBusy is true before the swap and leaves the old target', async () => {
      seedOld();

      await expect(install(() => true)).rejects.toMatchObject({
        statusCode: 409,
        errorCode: 'TASK_CONCURRENCY_CONFLICT',
      });

      expect(fs.readFileSync(path.join(targetDir(), 'old.txt'), 'utf8')).toBe('previous');
      expect(fs.readdirSync(tmpDir)).toEqual(['steamcmd']);
    });

    it('installs when isBusy is false', async () => {
      seedOld();

      await install(() => false);

      expect(fs.readdirSync(targetDir())).toEqual(['steamcmd.exe']);
    });
  });
});
