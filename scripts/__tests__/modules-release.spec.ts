import { spawnSync } from 'node:child_process';
import { createHash, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { archivePackage } from '../archive-package';
import { packageDir, tarCommand } from '../package';
import { signRelease } from '../sign-release';
import { checkReleaseKey } from '../smoke-package';

const workspace = fileURLToPath(new URL('../..', import.meta.url));
const windows = process.platform === 'win32';
const VERSION = '1.2.3';
const LINUX = `aegis-${VERSION}-linux-x64.tar.gz`;
const WINDOWS = `aegis-${VERSION}-windows-x64.zip`;

const PEM = {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
} as const;
// Throwaway keys: generated here, never written into the repository.
const KEYS = generateKeyPairSync('ed25519', PEM);
const OTHER = generateKeyPairSync('ed25519', PEM);
const RSA = generateKeyPairSync('rsa', { modulusLength: 2048, ...PEM });
const ENCRYPTED = generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'x' },
});

let root: string;

const at = (file: string) => path.join(root, file);
const has = (file: string) => existsSync(at(file));

async function put(file: string, content = 'x'): Promise<void> {
  await mkdir(path.dirname(at(file)), { recursive: true });
  await writeFile(at(file), content);
}

// Outside the repository, so that a copied script finds no node_modules above it.
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'aegis-release-spec-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

async function putArchives(dir = 'assets'): Promise<void> {
  await put(`${dir}/${LINUX}`, 'linux archive');
  await put(`${dir}/${WINDOWS}`, 'windows archive');
}

const sha256 = (content: string) => createHash('sha256').update(content).digest('hex');
const SUMS = `${sha256('linux archive')}  ${LINUX}\n${sha256('windows archive')}  ${WINDOWS}\n`;

describe('signRelease', () => {
  const sign = (privatePem: string | undefined, publicPem: string = KEYS.publicKey) =>
    signRelease(at('assets'), VERSION, privatePem, publicPem);

  const flipped = (bytes: Buffer) => {
    const copy = Buffer.from(bytes);
    copy.writeUInt8(copy.readUInt8(0) ^ 1, 0);
    return copy;
  };

  it('writes one checksum line per archive, linux first (AC-7)', async () => {
    await putArchives();

    await sign(KEYS.privateKey);

    await expect(readFile(at('assets/SHA256SUMS'), 'utf8')).resolves.toBe(SUMS);
    expect((await readdir(at('assets'))).sort()).toEqual(
      ['SHA256SUMS', 'SHA256SUMS.sig', LINUX, WINDOWS].sort(),
    );
  });

  it('signs SHA256SUMS with a raw signature that node:crypto verifies (AC-7)', async () => {
    await putArchives();

    await sign(KEYS.privateKey);

    const sums = await readFile(at('assets/SHA256SUMS'));
    const signature = await readFile(at('assets/SHA256SUMS.sig'));
    expect(signature).toHaveLength(64);
    expect(verify(null, sums, KEYS.publicKey, signature)).toBe(true);
    expect(verify(null, flipped(sums), KEYS.publicKey, signature)).toBe(false);
    expect(verify(null, sums, KEYS.publicKey, flipped(signature))).toBe(false);
  });

  const NOT_SET = 'RELEASE_SIGNING_KEY is not set.';
  const BAD_PRIVATE =
    'RELEASE_SIGNING_KEY is not a readable Ed25519 private key (unencrypted PKCS#8 PEM).';
  const MISMATCH = 'RELEASE_SIGNING_KEY does not match scripts/release-key.pub.';
  const BAD_PUBLIC = 'scripts/release-key.pub is not a readable Ed25519 public key.';

  it.each([
    ['unset', undefined, KEYS.publicKey, NOT_SET],
    ['empty', '', KEYS.publicKey, NOT_SET],
    ['not a key', 'secret-text', KEYS.publicKey, BAD_PRIVATE],
    ['encrypted', ENCRYPTED.privateKey, ENCRYPTED.publicKey, BAD_PRIVATE],
    ['an RSA key', RSA.privateKey, RSA.publicKey, BAD_PRIVATE],
    ['a public key', KEYS.publicKey, KEYS.publicKey, BAD_PRIVATE],
    ['another key pair', OTHER.privateKey, KEYS.publicKey, MISMATCH],
    ['a good key, no public file', KEYS.privateKey, '', BAD_PUBLIC],
    ['a good key, garbage public file', KEYS.privateKey, 'garbage', BAD_PUBLIC],
    ['a good key, RSA public file', KEYS.privateKey, RSA.publicKey, BAD_PUBLIC],
    ['a good key, private key as public file', KEYS.privateKey, KEYS.privateKey, BAD_PUBLIC],
  ])(
    'fails on %s with exactly one message and writes nothing (AC-6)',
    async (_case, privatePem, publicPem, message) => {
      await putArchives();

      const error = await sign(privatePem, publicPem).then(
        () => undefined,
        (reason: Error) => reason,
      );

      // The whole message and no cause: nothing of a key can travel with it.
      expect(error?.message).toBe(message);
      expect(error?.cause).toBeUndefined();
      expect((await readdir(at('assets'))).sort()).toEqual([LINUX, WINDOWS].sort());
    },
  );

  it.each([LINUX, WINDOWS])('names the missing archive %s', async name => {
    await putArchives();
    await rm(at(`assets/${name}`));

    await expect(sign(KEYS.privateKey)).rejects.toThrow(`Missing release file: ${name}`);

    expect(has('assets/SHA256SUMS')).toBe(false);
  });

  it('names an extra file and signs nothing', async () => {
    await putArchives();
    await put('assets/aegis-1.2.2-linux-x64.tar.gz');

    await expect(sign(KEYS.privateKey)).rejects.toThrow('aegis-1.2.2-linux-x64.tar.gz');

    expect(has('assets/SHA256SUMS.sig')).toBe(false);
  });
});

// A copy of the script beside a throwaway public key, with no install: as the publish job runs it.
describe('sign-release.ts command', () => {
  beforeEach(async () => {
    await put('package.json', '{"type":"module"}');
    await mkdir(at('scripts'));
    await copyFile(path.join(workspace, 'scripts/sign-release.ts'), at('scripts/sign-release.ts'));
    await putArchives();
  });

  const command = (key: string | undefined) =>
    spawnSync(process.execPath, [at('scripts/sign-release.ts'), at('assets'), VERSION], {
      env: { ...process.env, RELEASE_SIGNING_KEY: key },
      encoding: 'utf8',
      timeout: 20_000,
    });

  it('signs with the key from RELEASE_SIGNING_KEY and prints no key text (NFR-1, NFR-3)', async () => {
    await put('scripts/release-key.pub', KEYS.publicKey);

    const result = command(KEYS.privateKey);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout + result.stderr).not.toContain('PRIVATE KEY');
    expect(result.stdout + result.stderr).not.toContain(KEYS.privateKey.split('\n')[1]);
    await expect(readFile(at('assets/SHA256SUMS'), 'utf8')).resolves.toBe(SUMS);
  });

  it('exits 1 with one line that holds no key text when the key does not match (AC-6)', async () => {
    await put('scripts/release-key.pub', KEYS.publicKey);

    const result = command(OTHER.privateKey);

    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe(
      'RELEASE_SIGNING_KEY does not match scripts/release-key.pub.',
    );
    expect(result.stdout).toBe('');
  });

  it('exits 1 and names the public key file when it is not there (AC-6)', () => {
    const result = command(KEYS.privateKey);

    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe(
      'scripts/release-key.pub is not a readable Ed25519 public key.',
    );
  });
});

describe('archivePackage', () => {
  const folder = `aegis-${VERSION}-${windows ? 'windows' : 'linux'}-x64`;
  const out = `release/${folder}`;
  const archive = `${out}${windows ? '.zip' : '.tar.gz'}`;

  beforeEach(async () => {
    await put('package.json', `{"version":"${VERSION}"}`);
  });

  async function assemble(): Promise<void> {
    await put(`${out}/bin/node`, 'node');
    await put(`${out}/bin/aegis.sh`, '#!/bin/sh\n');
    await put(`${out}/release-key.pub`, KEYS.publicKey);
    await put(`${out}/app/server/main.js`, 'server');
    await mkdir(at(`${out}/manager-data`));
    await chmod(at(`${out}/bin/node`), 0o755);
    await chmod(at(`${out}/bin/aegis.sh`), 0o755);
  }

  function entries(): string[] {
    const list = spawnSync(tarCommand(), ['-tf', at(archive)], { encoding: 'utf8' });
    expect(list.status, list.stderr).toBe(0);
    return list.stdout.split(/\r?\n/).filter(Boolean);
  }

  it('makes the archive of this platform with the package version in its name (AC-2)', async () => {
    await assemble();

    await expect(archivePackage(root)).resolves.toBe(at(archive));

    expect(path.dirname(packageDir(root))).toBe(at('release'));
    expect((await readdir(at('release'))).sort()).toEqual([folder, path.basename(archive)].sort());
  });

  it('puts everything under one top folder, the empty manager-data included (AC-8)', async () => {
    await assemble();

    await archivePackage(root);

    const names = entries();
    expect(names.filter(name => !name.startsWith(`${folder}/`))).toEqual([]);
    expect(names).toEqual(
      expect.arrayContaining(
        ['manager-data/', 'release-key.pub', 'bin/node', 'app/server/main.js'].map(
          name => `${folder}/${name}`,
        ),
      ),
    );
  });

  it('leaves the extracted archive where the package folder was (AC-8)', async () => {
    await assemble();

    await archivePackage(root);

    await expect(readFile(at(`${out}/app/server/main.js`), 'utf8')).resolves.toBe('server');
    await expect(readdir(at(`${out}/manager-data`))).resolves.toEqual([]);
  });

  it.skipIf(windows)('keeps bin/node and bin/aegis.sh at mode 755 (AC-8)', async () => {
    await assemble();

    await archivePackage(root);

    for (const file of ['bin/node', 'bin/aegis.sh']) {
      expect((await stat(at(`${out}/${file}`))).mode & 0o777).toBe(0o755);
    }
  });

  it('replaces an archive of an earlier run', async () => {
    await assemble();
    await put(archive, 'half written');

    await archivePackage(root);

    expect(entries()).toContain(`${folder}/app/server/main.js`);
  });

  it('refuses a package that holds data, and leaves it as it was', async () => {
    await assemble();
    await put(`${out}/manager-data/.vault.key`, 'key');

    await expect(archivePackage(root)).rejects.toThrow('is not empty');

    expect(has(archive)).toBe(false);
    await expect(readFile(at(`${out}/manager-data/.vault.key`), 'utf8')).resolves.toBe('key');
  });

  it('fails when there is no package', async () => {
    await expect(archivePackage(root)).rejects.toThrow('No package at');

    expect(has(archive)).toBe(false);
  });
});

describe('smoke check of the release key', () => {
  const MESSAGE = 'release-key.pub is missing, is not a public key, or differs';

  it('accepts the public key of the repository (AC-9)', async () => {
    await put('release-key.pub', KEYS.publicKey);

    expect(() => checkReleaseKey(root, KEYS.publicKey)).not.toThrow();
  });

  it('fails without the file', () => {
    expect(() => checkReleaseKey(root, KEYS.publicKey)).toThrow(MESSAGE);
  });

  it('fails on another public key', async () => {
    await put('release-key.pub', OTHER.publicKey);

    expect(() => checkReleaseKey(root, KEYS.publicKey)).toThrow(MESSAGE);
  });

  it('fails on a private key, even one that equals the repository file (AC-9)', async () => {
    await put('release-key.pub', KEYS.privateKey);

    expect(() => checkReleaseKey(root, KEYS.privateKey)).toThrow(MESSAGE);
  });
});

describe('the release key in the repository', () => {
  const file = path.join(workspace, 'scripts/release-key.pub');

  // Skipped until the maintainer adds the key; `build:package` fails without it.
  it.skipIf(!existsSync(file))('is an Ed25519 public key and no private key (AC-9)', async () => {
    const pem = await readFile(file, 'utf8');

    expect(pem.startsWith('-----BEGIN PUBLIC KEY-----')).toBe(true);
    expect(pem).not.toContain('PRIVATE KEY');
    expect(createPublicKey(pem).asymmetricKeyType).toBe('ed25519');
  });

  it('keeps private key files out of git (NFR-1)', async () => {
    const ignore = await readFile(path.join(workspace, '.gitignore'), 'utf8');

    expect(ignore.split(/\r?\n/)).toContain('*.key');
  });
});

describe('the documented Node verify command', () => {
  async function verifyCommand() {
    const readme = await readFile(path.join(workspace, 'README.md'), 'utf8');
    const script = /^node -e "(.*SHA256SUMS\.sig.*)"\r?$/m.exec(readme)?.[1];
    expect(script, 'README has no `node -e` verify command').toBeDefined();
    return spawnSync(process.execPath, ['-e', script ?? ''], { cwd: root, encoding: 'utf8' });
  }

  beforeEach(async () => {
    await putArchives('.');
    // `signRelease` wants a folder with the archives only, so the key is added after signing.
    await signRelease(root, VERSION, KEYS.privateKey, KEYS.publicKey);
    await put('release-key.pub', KEYS.publicKey);
  });

  it('accepts the signed files (AC-10)', async () => {
    const result = await verifyCommand();

    expect(result.stdout.trim(), result.stderr).toBe('Signature OK');
    expect(result.status).toBe(0);
  });

  it('reports a changed SHA256SUMS (AC-10)', async () => {
    await put('SHA256SUMS', SUMS.replace(LINUX, WINDOWS));

    const result = await verifyCommand();

    expect(result.stdout.trim(), result.stderr).toBe('BAD SIGNATURE');
    expect(result.status).toBe(1);
  });
});

const read = async (file: string) =>
  (await readFile(path.join(workspace, file), 'utf8')).replaceAll('\r\n', '\n');
const release = () => read('.github/workflows/release-please.yaml');

/** The text of each job, by its id. */
async function jobs(): Promise<Record<string, string>> {
  const body = (await release()).split('\njobs:\n')[1] ?? '';
  const parts = body.split(/^ {2}([\w-]+):\n/m);
  const found: Record<string, string> = {};
  for (let i = 1; i < parts.length; i += 2) found[parts[i] ?? ''] = parts[i + 1] ?? '';
  return found;
}

const job = async (id: string) => (await jobs())[id] ?? '';

describe('the release workflow', () => {
  it('runs on a push to master only (AC-12)', async () => {
    const triggers = /^on:\n((?: .*\n)+)/m.exec(await release())?.[1];

    expect(triggers).toBe('  push:\n    branches: [master]\n');
  });

  it('gives no rights by default and contents: write to the publish job only (NFR-2)', async () => {
    const all = await jobs();

    expect(await release()).toContain('\npermissions: {}\n');
    expect(Object.keys(all).filter(id => /: write\b/.test(all[id] ?? ''))).toEqual(['publish']);
    expect(all.publish).toContain('contents: write');
    expect(all.build).toContain('contents: read');
  });

  it('reads the signing key in the publish job only, in the release environment (AC-12)', async () => {
    const all = await jobs();
    const uses = (await release()).match(/secrets\.RELEASE_SIGNING_KEY/g);

    expect(uses).toHaveLength(1);
    expect(all.publish).toContain('secrets.RELEASE_SIGNING_KEY');
    expect(all.publish).toContain('environment: release');
  });

  it('gives the other workflows no signing key (AC-12, NFR-5)', async () => {
    const dir = '.github/workflows';
    for (const name of await readdir(path.join(workspace, dir))) {
      if (name === 'release-please.yaml') continue;
      expect(await read(`${dir}/${name}`), name).not.toContain('RELEASE_SIGNING_KEY');
    }
    expect(await read(`${dir}/package.yaml`)).not.toContain('secrets.');
  });

  it('installs, builds and restores no cache in the job that holds the key (NFR-1)', async () => {
    const publish = await job('publish');

    expect(publish).not.toMatch(/setup-workspace|actions\/cache|\b(pnpm|npm|npx|yarn) /);
    expect(publish).toContain('package-manager-cache: false');
  });

  it('restores no shared cache in the job whose output gets signed (NFR-1)', async () => {
    const build = await job('build');

    expect(build).toMatch(/setup-workspace\n {8}with:\n {10}cache: 'false'\n/);
    expect(build).not.toContain('actions/cache');
  });

  it('turns the pnpm and Nx caches off with the `cache` input, which is on by default', async () => {
    const action = await read('.github/actions/setup-workspace/action.yml');
    const steps = action.split('\n    - name: ');
    const node = steps.find(step => step.includes('actions/setup-node@'));
    const cached = steps.filter(step => step.includes('actions/cache'));

    expect(action).toMatch(/^ {2}cache:\n(?: {4}.*\n)*? {4}default: 'true'\n/m);
    expect(node).toContain("cache: ${{ inputs.cache == 'true' && 'pnpm' || '' }}\n");
    expect(node).toContain('package-manager-cache: ${{ inputs.cache }}');
    expect(cached).toHaveLength(1);
    expect(cached[0]).toContain("if: inputs.cache == 'true'\n");
  });

  it('pins every action to a commit SHA (NFR-2)', async () => {
    const used = [...(await release()).matchAll(/uses: (\S+)/g)]
      .map(match => match[1] ?? '')
      .filter(action => !action.startsWith('./'));

    expect(used.length).toBeGreaterThan(0);
    expect(used.filter(action => !/@[0-9a-f]{40}$/.test(action))).toEqual([]);
  });

  it('builds both platforms from the release commit only when publishing is on (AC-1, AC-2)', async () => {
    const build = await job('build');

    expect(build).toContain("if: needs.release-please.outputs.publish == 'true'");
    expect(build).toContain('os: [windows-latest, ubuntu-22.04]');
    expect(build).toContain('ref: ${{ needs.release-please.outputs.sha }}');
    expect(build).toMatch(/build:package[\s\S]*archive-package\.ts[\s\S]*smoke:package/);
  });

  it('publishes only after every build leg succeeded (AC-4)', async () => {
    const publish = await job('publish');

    expect(publish).toContain('needs: [release-please, build]');
    // A condition such as `always()` would run it after a failed leg.
    expect(publish).not.toMatch(/(?:^ {4}if:)|(?:continue-on-error)/m);
  });

  it('creates releases as drafts, and the release pull request after the tag (AC-3, AC-11)', async () => {
    const config = JSON.parse(await read('release-please-config.json')) as { draft?: boolean };

    expect(config.draft).toBe(true);
    expect(await job('release-please')).toContain('skip-github-pull-request: true');
    expect(await job('release-pr')).toContain('skip-github-release: true');
    expect(await job('release-pr')).toContain('needs: release-please');
  });
});

// The shell steps of the workflow, run as GitHub runs them (`bash -e`) against a stub `gh`.
describe('the release workflow steps', () => {
  // On Windows, Git's bash: the `bash` on PATH may be the WSL one.
  const bash = windows
    ? path.join(process.env.ProgramFiles ?? String.raw`C:\Program Files`, 'Git/bin/bash.exe')
    : '/bin/bash';
  const TAG = `v${VERSION}`;
  const SHA = 'a'.repeat(40);
  const NAMES = ['SHA256SUMS', 'SHA256SUMS.sig', LINUX, WINDOWS];
  const GH = `gh() {
  printf '%s\\n' "$*" >> calls
  case "$*" in
    'release view '*isDraft*) echo "$STUB_DRAFT" ;;
    'release view '*assets*) printf '%s\\n' $STUB_ASSETS ;;
    'release upload '*) return "$STUB_UPLOAD" ;;
    'api '*git/refs' '*) echo "$SHA" > tag ;;
    'api '*git/ref/tags/*) test -f tag && cat tag ;;
  esac
}
`;

  async function runStep(name: string, env: Record<string, string> = {}) {
    const text = (await release()).split(`- name: ${name}\n`)[1] ?? '';
    const block = /\n {8}run: \|\n((?: {10}.*\n?)+)/.exec(text.split('\n      - name:')[0] ?? '');
    expect(block, `no script in step "${name}"`).not.toBeNull();
    const result = spawnSync(bash, ['-e', '-c', GH + (block?.[1] ?? '')], {
      cwd: root,
      encoding: 'utf8',
      timeout: 20_000,
      env: {
        ...process.env,
        TAG,
        SHA,
        GH_REPO: 'owner/repo',
        GITHUB_OUTPUT: 'output',
        STUB_DRAFT: 'true',
        STUB_ASSETS: NAMES.join(' '),
        STUB_UPLOAD: '0',
        ...env,
      },
    });
    const calls = has('calls') ? (await readFile(at('calls'), 'utf8')).trim().split('\n') : [];
    return { status: result.status, stderr: result.stderr, calls };
  }

  const PUBLISH = `release edit ${TAG} --draft=false`;
  const published = (calls: string[]) => calls.includes(PUBLISH);

  describe('publish now or keep the draft', () => {
    const STEP = 'Publish now, or keep the draft for the packages';

    it('keeps the draft and asks for the packages when the variable is `true`', async () => {
      const result = await runStep(STEP, { PUBLISH: 'true' });

      expect(result.status, result.stderr).toBe(0);
      expect(result.calls).toEqual([]);
      await expect(readFile(at('output'), 'utf8')).resolves.toBe('publish=true\n');
    });

    it.each(['', 'false', 'TRUE', 'True', '1', 'true '])(
      'publishes the empty release at once when the variable is %j (AC-1)',
      async value => {
        const result = await runStep(STEP, { PUBLISH: value });

        expect(result.status, result.stderr).toBe(0);
        expect(result.calls).toEqual([PUBLISH]);
        expect(has('output')).toBe(false);
      },
    );
  });

  describe('make sure the tag exists', () => {
    const STEP = 'Make sure the tag exists';
    const created = (calls: string[]) => calls.filter(call => call.includes('git/refs '));

    it('creates a missing tag on the release commit (AC-3)', async () => {
      const result = await runStep(STEP);

      expect(result.status, result.stderr).toBe(0);
      expect(created(result.calls)).toEqual([
        `api repos/owner/repo/git/refs -f ref=refs/tags/${TAG} -f sha=${SHA}`,
      ]);
    });

    it('leaves a tag that is already there', async () => {
      await put('tag', SHA);

      const result = await runStep(STEP);

      expect(result.status, result.stderr).toBe(0);
      expect(created(result.calls)).toEqual([]);
    });

    it('fails on a tag that points to another commit (AC-2)', async () => {
      await put('tag', 'b'.repeat(40));

      const result = await runStep(STEP);

      expect(result.status).not.toBe(0);
      expect(created(result.calls)).toEqual([]);
    });
  });

  describe('attach the files and publish', () => {
    const STEP = 'Attach the files and publish';

    beforeEach(async () => {
      for (const name of NAMES) await put(`assets/${name}`);
    });

    it('uploads the four files over partial ones, then publishes last (AC-2, AC-5)', async () => {
      const result = await runStep(STEP);

      expect(result.status, result.stderr).toBe(0);
      const upload = result.calls.find(call => call.startsWith('release upload '));
      for (const name of NAMES) expect(upload).toContain(`assets/${name}`);
      expect(upload).toContain('--clobber');
      expect(result.calls.at(-1)).toBe(PUBLISH);
    });

    it('touches nothing when the release is no draft (AC-5)', async () => {
      const result = await runStep(STEP, { STUB_DRAFT: 'false' });

      expect(result.status).not.toBe(0);
      expect(result.calls.some(call => call.startsWith('release upload '))).toBe(false);
      expect(published(result.calls)).toBe(false);
    });

    it('leaves the draft when the upload fails (AC-4)', async () => {
      const result = await runStep(STEP, { STUB_UPLOAD: '1' });

      expect(result.status).not.toBe(0);
      expect(published(result.calls)).toBe(false);
    });

    it.each([
      ['a file is missing', NAMES.slice(1)],
      ['a file is extra', [...NAMES, 'notes.txt']],
    ])('leaves the draft when %s on the release (AC-4)', async (_case, attached) => {
      const result = await runStep(STEP, { STUB_ASSETS: attached.join(' ') });

      expect(result.status).not.toBe(0);
      expect(published(result.calls)).toBe(false);
    });
  });
});
