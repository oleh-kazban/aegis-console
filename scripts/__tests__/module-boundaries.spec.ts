import { ESLint, Linter } from 'eslint';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tseslint from 'typescript-eslint';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { listedExternalIds, moduleBoundaries } from '../eslint/module-boundaries.js';

const workspace = fileURLToPath(new URL('../..', import.meta.url));
const linter = new Linter({ cwd: workspace });

function lint(file: string, code: string): string[] {
  return linter
    .verify(
      code,
      [
        {
          files: ['**/*.{ts,tsx}'],
          languageOptions: { parser: tseslint.parser as Linter.Parser },
          plugins: { aegis: { rules: { 'module-boundaries': moduleBoundaries } } },
          rules: { 'aegis/module-boundaries': 'error' },
        },
      ],
      { filename: path.join(workspace, file) },
    )
    .map(message => message.message);
}

const APP = 'apps/server/src/app/app.ts';
const LIB = 'libs/ui/src/lib/thing.ts';
const WEB = 'modules/alpha/web/index.ts';
const SERVER = 'modules/alpha/server/index.ts';
const CONTRACTS = 'modules/alpha/contracts/schema.ts';
const MANIFEST = 'modules/alpha/manifest.ts';
const EXTERNAL = 'modules-external/beta/server/index.ts';

const from = (specifier: string) => `import { x } from '${specifier}';`;

describe('forbidden imports fail and are named', () => {
  it.each([
    ['core, relative', APP, '../../../../modules/alpha/manifest'],
    ['core, relative into external', APP, '../../../../modules-external/beta/server'],
    ['core, root path', LIB, 'modules/alpha/web'],
    ['core, leading slash', 'apps/web/src/main.tsx', '/modules-external/beta/web'],
    ['module to module', WEB, '../../gamma/web'],
    ['tracked to external', SERVER, '../../../modules-external/beta/server'],
    ['external to tracked', EXTERNAL, '../../../modules/alpha/server'],
    ['module to module, root path', SERVER, 'modules/gamma/server'],
    ['module to core alias', SERVER, '@aegis/platform'],
    ['module to core subpath alias', WEB, '@aegis/web/core/i18n'],
    ['module to core, relative', SERVER, '../../../apps/server/src/app/app'],
    ['module to module-api by relative path', SERVER, '../../../libs/api-contracts/src/module-api'],
    ['module to a root file', WEB, '../../../vitest.shared'],
    ['module to a file beside the modules', WEB, '../../build-list.json'],
    ['web to own server', WEB, '../server'],
    ['server to own web', SERVER, '../web'],
    ['web to better-sqlite3', WEB, 'better-sqlite3'],
    ['web to fastify', WEB, 'fastify'],
    ['web to a fastify plugin', WEB, '@fastify/static'],
    ['web to node:child_process', WEB, 'node:child_process'],
    ['web to node:fs', WEB, 'node:fs'],
    ['web to fs/promises', WEB, 'fs/promises'],
    ['external web to node:fs', 'modules-external/beta/web/page.tsx', 'node:fs'],
    ['contracts to a package', CONTRACTS, 'react'],
    ['contracts to a node module', CONTRACTS, 'node:path'],
    ['contracts to server code', CONTRACTS, '../server'],
    ['contracts to web code', CONTRACTS, '../web/index'],
    ['manifest runtime import', MANIFEST, 'zod'],
    ['server to the web entry', SERVER, '@aegis/module-api/web'],
    ['server to the web test kit', SERVER, '@aegis/module-api/web/testing'],
    ['web to the server entry', WEB, '@aegis/module-api/server'],
    ['web to the server test kit', WEB, '@aegis/module-api/server/testing'],
    ['module to an unknown subpath', SERVER, '@aegis/module-api/server/internal'],
    ['module to a path under ui', WEB, '@aegis/ui/styles'],
    ['module to the api client', WEB, '@aegis/api-client'],
    ['module to the database', SERVER, '@aegis/database'],
    ['module to the web alias', WEB, '@aegis/web/components'],
    ['production server code to its test kit', SERVER, '@aegis/module-api/server/testing'],
    ['production web code to its test kit', WEB, '@aegis/module-api/web/testing'],
    [
      'a production root file to a test kit',
      'modules/alpha/helpers.ts',
      '@aegis/module-api/server/testing',
    ],
    ['contracts to the server entry', CONTRACTS, '@aegis/module-api/server'],
    ['contracts to ui', CONTRACTS, '@aegis/ui'],
    ['manifest runtime import of api-contracts', MANIFEST, '@aegis/api-contracts'],
  ])('%s', (_name, file, specifier) => {
    const messages = lint(file, from(specifier));

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(specifier);
  });

  it.each([
    ['side-effect import', (s: string) => `import '${s}';`],
    ['named re-export', (s: string) => `export { x } from '${s}';`],
    ['star re-export', (s: string) => `export * from '${s}';`],
    ['type import', (s: string) => `import type { X } from '${s}';`],
    ['dynamic import', (s: string) => `await import('${s}');`],
    ['template dynamic import', (s: string) => `await import(\`${s}\`);`],
    ['require', (s: string) => `require('${s}');`],
    ['import type query', (s: string) => `type X = import('${s}').X;`],
    ['import-equals require', (s: string) => `import x = require('${s}');`],
  ])('in the form of a %s, from core and from a module', (_name, code) => {
    expect(lint(APP, code('../../../../modules/alpha/web'))).toHaveLength(1);
    expect(lint(WEB, code('../../gamma/web'))).toHaveLength(1);
  });

  it.each([
    "import.meta.glob('../../../modules/*/web/index.ts');",
    "import.meta.glob(['./local/*.ts', '../../../modules-external/**']);",
  ])('from core through %s', code => {
    expect(lint('apps/web/src/main.tsx', code)).toHaveLength(1);
  });

  it('rejects a computed dynamic import in a module', () => {
    expect(lint(WEB, 'const name = "x"; await import(`../../${name}`);')).toHaveLength(1);
  });
});

describe('allowed imports pass', () => {
  it.each([
    ['core to core', APP, '../config/env'],
    ['core to a library', APP, '@aegis/platform'],
    ['core to the generated file', APP, '../modules.generated'],
    ['core to a package', APP, 'fastify'],
    ['module to its own file', WEB, './page'],
    ['module web to its contracts', WEB, '../contracts/schema'],
    ['module server to its contracts', SERVER, '../contracts/schema'],
    ['module to its own root path', SERVER, 'modules/alpha/contracts/schema'],
    ['module to module-api', SERVER, '@aegis/module-api'],
    ['module web to a package', WEB, 'react'],
    ['module server to node:fs', SERVER, 'node:fs'],
    ['module server to fastify', SERVER, 'fastify'],
    ['contracts to zod', CONTRACTS, 'zod'],
    ['contracts to module-api', CONTRACTS, '@aegis/module-api'],
    ['contracts to api-contracts', CONTRACTS, '@aegis/api-contracts'],
    [
      'a nested server test to the server kit',
      'modules/alpha/server/routes.test.ts',
      '@aegis/module-api/server/testing',
    ],
    [
      'a server fixture to the server kit',
      'modules/alpha/server/__fixtures__/app.ts',
      '@aegis/module-api/server/testing',
    ],
    [
      'a web fixture to the web kit',
      'modules/alpha/web/__fixtures__/render.tsx',
      '@aegis/module-api/web/testing',
    ],
    ['module web to the web entry', WEB, '@aegis/module-api/web'],
    ['module web to ui', WEB, '@aegis/ui'],
    ['module web to api-contracts', WEB, '@aegis/api-contracts'],
    ['module server to the server entry', SERVER, '@aegis/module-api/server'],
    ['module server to api-contracts', SERVER, '@aegis/api-contracts'],
    ['root web spec to the web kit', 'modules/alpha/web.spec.tsx', '@aegis/module-api/web/testing'],
    [
      'root server spec to the server kit',
      'modules/alpha/server.spec.ts',
      '@aegis/module-api/server/testing',
    ],
    ['root spec to the other side', 'modules/alpha/server.spec.ts', '@aegis/module-api/web'],
    ['contracts to contracts', CONTRACTS, './other'],
    ['contracts spec to vitest', 'modules/alpha/contracts/schema.spec.ts', 'vitest'],
  ])('%s', (_name, file, specifier) => {
    expect(lint(file, from(specifier))).toEqual([]);
  });

  it('allows a type import in a manifest', () => {
    const code = "import type { ModuleManifest } from '@aegis/module-api';";

    expect(lint(MANIFEST, code)).toEqual([]);
  });

  it('does not treat a tool config directly in modules/ as module code', () => {
    expect(lint('modules/vitest.config.ts', from('../vitest.shared.ts'))).toEqual([]);
  });
});

describe('listed external ids', () => {
  let root: string;

  beforeEach(async () => {
    vi.stubEnv('AEGIS_MODULES_FILE', undefined);
    await mkdir(path.join(workspace, 'tmp'), { recursive: true });
    root = await mkdtemp(path.join(workspace, 'tmp', 'boundaries-spec-'));
    await mkdir(path.join(root, 'modules/alpha'), { recursive: true });
    await mkdir(path.join(root, 'modules-external/beta'), { recursive: true });
    await mkdir(path.join(root, 'modules-external/unlisted'), { recursive: true });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  });

  it('returns only listed ids that have an external folder', async () => {
    await writeFile(path.join(root, 'modules/build-list.json'), '["alpha","beta","..",7]');

    expect(listedExternalIds(root)).toEqual(['beta']);
  });

  it('follows AEGIS_MODULES_FILE', async () => {
    await writeFile(path.join(root, 'modules/build-list.json'), '["beta"]');
    await writeFile(path.join(root, 'other.json'), '["unlisted"]');
    vi.stubEnv('AEGIS_MODULES_FILE', 'other.json');

    expect(listedExternalIds(root)).toEqual(['beta', 'unlisted']);
  });

  it('reads lists in object form, mixed with plain arrays', async () => {
    await writeFile(path.join(root, 'modules/build-list.json'), '{"modules":["beta"]}');
    await writeFile(path.join(root, 'other.json'), '["unlisted"]');
    vi.stubEnv('AEGIS_MODULES_FILE', 'other.json');

    expect(listedExternalIds(root)).toEqual(['beta', 'unlisted']);
  });

  it.each(['{', '{"a":1}'])('returns none for the bad list %j', async content => {
    await writeFile(path.join(root, 'modules/build-list.json'), content);

    expect(listedExternalIds(root)).toEqual([]);
  });
});

describe('repository lint config', () => {
  const eslint = new ESLint({ cwd: workspace });

  it.each([APP, LIB, WEB, SERVER, CONTRACTS, MANIFEST])(
    'applies the boundary rule to %s',
    async file => {
      const config = await eslint.calculateConfigForFile(file);

      expect(config?.rules?.['aegis/module-boundaries']).toEqual([2]);
    },
    30_000,
  );

  it.each(['apps/server/src/modules.generated.ts', 'apps/web/src/modules.generated.ts'])(
    'exempts the generated file %s',
    async file => {
      await expect(eslint.isPathIgnored(file)).resolves.toBe(true);
    },
  );

  it('ignores an external module that the build list does not name', async () => {
    await expect(eslint.isPathIgnored('modules-external/unlisted-x/web/index.ts')).resolves.toBe(
      true,
    );
  });
});
