// Writes SHA256SUMS for the release archives and signs it with Ed25519 (DSM-00276).
// Usage: node scripts/sign-release.ts <dir> <version>, with the key in RELEASE_SIGNING_KEY
// Run by plain `node`, with `node:` imports only: the job that holds the key installs nothing.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  sign,
  verify,
} from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

// The crypto errors are dropped on purpose: no message may carry anything of the key.
function privateKey(pem: string): KeyObject {
  try {
    const key = createPrivateKey(pem);
    if (key.asymmetricKeyType === 'ed25519') return key;
  } catch {
    // Reported below.
  }
  throw new Error(
    'RELEASE_SIGNING_KEY is not a readable Ed25519 private key (unencrypted PKCS#8 PEM).',
  );
}

function publicKey(pem: string): KeyObject {
  try {
    // `createPublicKey` also takes a private key, which must never be the committed file.
    if (pem.startsWith('-----BEGIN PUBLIC KEY-----')) {
      const key = createPublicKey(pem);
      if (key.asymmetricKeyType === 'ed25519') return key;
    }
  } catch {
    // Reported below.
  }
  throw new Error('scripts/release-key.pub is not a readable Ed25519 public key.');
}

export async function signRelease(
  dir: string,
  version: string,
  privatePem: string | undefined,
  publicPem: string,
): Promise<void> {
  // In the order of SHA256SUMS: by name.
  const archives = [`aegis-${version}-linux-x64.tar.gz`, `aegis-${version}-windows-x64.zip`];
  const found = await readdir(dir);
  const missing = archives.find(name => !found.includes(name));
  if (missing) throw new Error(`Missing release file: ${missing}`);
  const extra = found.find(name => !archives.includes(name));
  if (extra) throw new Error(`Unexpected file in the release folder: ${extra}`);

  if (!privatePem) throw new Error('RELEASE_SIGNING_KEY is not set.');
  const signingKey = privateKey(privatePem);
  const committed = publicKey(publicPem);
  const spki = (key: KeyObject) => key.export({ type: 'spki', format: 'der' });
  if (!spki(createPublicKey(signingKey)).equals(spki(committed))) {
    throw new Error('RELEASE_SIGNING_KEY does not match scripts/release-key.pub.');
  }

  const lines = await Promise.all(
    archives.map(async name => {
      const content = await readFile(path.join(dir, name));
      return `${createHash('sha256').update(content).digest('hex')}  ${name}\n`;
    }),
  );
  const sums = Buffer.from(lines.join(''), 'utf8');
  const signature = sign(null, sums, signingKey);
  if (!verify(null, sums, committed, signature)) {
    throw new Error('The signature does not verify against scripts/release-key.pub.');
  }
  await writeFile(path.join(dir, 'SHA256SUMS'), sums);
  await writeFile(path.join(dir, 'SHA256SUMS.sig'), signature);
}

if (import.meta.main) {
  try {
    const [dir, version] = process.argv.slice(2);
    if (!dir || !version) throw new Error('Usage: node scripts/sign-release.ts <dir> <version>');
    const committed = await readFile(
      path.join(import.meta.dirname, 'release-key.pub'),
      'utf8',
    ).catch(() => '');
    await signRelease(dir, version, process.env.RELEASE_SIGNING_KEY, committed);
    console.log(`Signed: ${path.join(dir, 'SHA256SUMS')}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
