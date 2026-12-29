import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CONFIG_KEYS, packageEnv, packageRoot, readConfigFile } from './config-file';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-conf-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const conf = (text: string) => fs.writeFileSync(path.join(root, 'aegis.conf'), text);
const failure = () => {
  try {
    readConfigFile(root);
  } catch (error) {
    return (error as Error).message;
  }
  return 'no error';
};

describe('readConfigFile (AC-6)', () => {
  it('reads KEY=value lines and ignores blank lines, comments, a BOM and CRLF', () => {
    conf(
      '\uFEFF# Aegis\r\n\r\n  PORT = 8123  \r\nCORS_ORIGIN=http://a.test/?q=1\r\n  # HOST=x\r\n',
    );

    expect(readConfigFile(root)).toEqual({ PORT: '8123', CORS_ORIGIN: 'http://a.test/?q=1' });
  });

  it('keeps quotes and inline hashes as part of the value', () => {
    conf('STEAM_VAULT_KEY="a # b"\n');

    expect(readConfigFile(root)).toEqual({ STEAM_VAULT_KEY: '"a # b"' });
  });

  it('treats an empty value as unset', () => {
    conf('PORT=\nSESSION_SECRET=\nDSM_DATA_DIR=\n');

    expect(readConfigFile(root)).toEqual({});
  });

  it('resolves relative paths against the package root and keeps absolute ones', () => {
    const web = path.join(os.tmpdir(), 'web');
    conf(`DSM_DATA_DIR=../data\nDSM_WEB_DIR=${web}\n`);

    expect(readConfigFile(root)).toEqual({
      DSM_DATA_DIR: path.resolve(root, '../data'),
      DSM_WEB_DIR: web,
    });
  });

  it('gives no settings without a file', () => {
    expect(readConfigFile(root)).toEqual({});
  });

  it('asks for an administrator shell when the file cannot be read', () => {
    fs.mkdirSync(path.join(root, 'aegis.conf'));

    expect(failure()).toContain('Run from an administrator shell.');
  });

  it.each([
    ['a line without =', 'secret-marker', 'line 2: expected KEY=value'],
    ['a line without a key', '=secret-marker', 'line 2: expected KEY=value'],
    ['an unknown key', 'PROT=secret-marker', 'line 2: unknown setting PROT'],
    ['a port that is no number', 'PORT=secret-marker', 'line 2: invalid value for PORT'],
    ['a short secret', 'SESSION_SECRET=secret-marker', 'line 2: invalid value for SESSION_SECRET'],
    ['a bad proxy list', 'TRUST_PROXY=secret-marker', 'line 2: invalid value for TRUST_PROXY'],
    ['a repeated key', 'HOST=secret-marker', 'line 2: duplicate setting HOST'],
  ])('stops on %s, naming file and line but not the value', (_name, line, reason) => {
    conf(`HOST=127.0.0.1\n${line}\n`);

    const message = failure();

    expect(message).toContain(`${path.join(root, 'aegis.conf')} ${reason}`);
    expect(message).not.toContain('secret-marker');
  });

  it.each([
    ['a colon instead of =', 'STEAM_VAULT_KEY: c2VjcmV0LW1hcmtlcg='],
    ['a space instead of =', 'SESSION_SECRET secret-marker='],
    ['a key in lower case', 'port=1'],
    ['a key with a digit', 'secretMarker9=x'],
  ])('reports only file and line for %s, which may hold a secret', (_name, line) => {
    conf(`HOST=127.0.0.1\n${line}\n`);

    expect(failure()).toBe(`${path.join(root, 'aegis.conf')} line 2: unknown setting`);
  });

  it.each(['NODE_ENV', 'AEGIS_PACKAGE', 'AEGIS_SERVICE', 'NODE_OPTIONS', 'PATH'])(
    'does not let the file set %s (NFR-6)',
    key => {
      conf(`${key}=1\n`);

      expect(failure()).toContain(`unknown setting ${key}`);
    },
  );

  it('accepts only settings of the Configuration table (NFR-6)', () => {
    const doc = fs.readFileSync(
      fileURLToPath(new URL('../../../../docs/engineering/getting-started.md', import.meta.url)),
      'utf8',
    );
    const table = doc.split('## Configuration')[1]?.split('###')[0] ?? '';

    expect(CONFIG_KEYS.filter(key => !table.includes(`\`${key}\``))).toEqual([]);
  });
});

describe('packageEnv: precedence (AC-6)', () => {
  it('defaults the data folder to the package without a file', () => {
    expect(packageEnv({}, root)).toEqual({ DSM_DATA_DIR: path.join(root, 'manager-data') });
  });

  it('lets the file override the default', () => {
    conf('DSM_DATA_DIR=data\nPORT=8123\n');

    expect(packageEnv({}, root)).toEqual({ DSM_DATA_DIR: path.join(root, 'data'), PORT: '8123' });
  });

  it('lets the environment override the file and keeps other variables', () => {
    conf('DSM_DATA_DIR=data\nPORT=8123\n');

    expect(packageEnv({ PORT: '9000', DSM_DATA_DIR: '/x', OTHER: 'y' }, root)).toEqual({
      DSM_DATA_DIR: '/x',
      PORT: '9000',
      OTHER: 'y',
    });
  });

  it('does not let a blank or missing variable override the file or the default', () => {
    conf('PORT=8123\n');

    expect(packageEnv({ PORT: ' ', DSM_DATA_DIR: '', HOST: undefined }, root)).toEqual({
      DSM_DATA_DIR: path.join(root, 'manager-data'),
      PORT: '8123',
    });
  });

  it.runIf(process.platform === 'win32')('matches Windows variable names by any case', () => {
    conf('PORT=8123\n');

    expect(packageEnv({ Port: '9000', Path: 'p' }, root)).toMatchObject({
      PORT: '9000',
      Path: 'p',
    });
  });
});

describe('packageRoot', () => {
  it('is two folders above the server entry point', () => {
    expect(packageRoot(path.join(root, 'app', 'server', 'main.js'))).toBe(root);
  });

  it('uses the entry of this process by default', () => {
    expect(packageRoot()).toBe(packageRoot(process.argv[1]));
  });
});
