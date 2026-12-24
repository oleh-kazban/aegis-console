// `aegis/module-boundaries`: core never imports a module, and a module imports only its own
// files, installed packages and `@aegis/module-api`.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { listPath, MODULE_ID } from '../modules.ts';

const MODULE_FILE = /^(?:modules|modules-external)\/([^/]+)\/(.+)$/;
// A module folder, or a glob pattern that can match one.
const MODULE_TARGET = /^(?:modules|modules-external)\/(?:[a-z0-9-]+(?:\/|$)|[^/]*[*{])/;
const ROOT_RELATIVE = /^(?:modules|modules-external|apps|libs)(?:\/|$)/;
const WEB_FORBIDDEN =
  /^(?:node:|(?:better-sqlite3|fastify|drizzle-orm|node-pty|fs|child_process)(?:\/|$)|@fastify\/)/;
const MODULE_API = /^@aegis\/module-api(?:\/|$)/;
const TEST_FILE = /\.(?:spec|test)\.[tj]sx?$/;

/** Ids of the build list that have a folder in `modules-external/`. A bad list yields none. */
export function listedExternalIds(root) {
  try {
    const ids = JSON.parse(readFileSync(listPath(root), 'utf8'));
    return ids.filter(
      id =>
        typeof id === 'string' &&
        MODULE_ID.test(id) &&
        existsSync(path.join(root, 'modules-external', id)),
    );
  } catch {
    // The generator reports a bad list; lint only needs to know which folders to read.
    return [];
  }
}

/** The root-relative path a specifier points to, or `null` for a package. */
function resolveSpecifier(specifier, file) {
  const [bare] = specifier.split('?');
  const alias = /^@aegis\/([^/]+)(\/.*)?$/.exec(bare);
  if (alias) {
    const [, name, rest = ''] = alias;
    return name === 'web' ? `apps/web/src${rest}` : `libs/${name}/src${rest}`;
  }
  if (bare.startsWith('.')) return path.posix.join(path.posix.dirname(file), bare);
  if (bare.startsWith('/')) return path.posix.normalize(bare.slice(1));
  return ROOT_RELATIVE.test(bare) ? path.posix.normalize(bare) : null;
}

const isIn = (inside, part) => inside === part || inside?.startsWith(`${part}/`);

/** `manifest.ts` and `contracts/`: types and zod only. */
function contractsViolation({ specifier, typeOnly, rest }, target, inside) {
  if (rest === 'manifest.ts' && !typeOnly) return 'manifestRuntime';
  if (target === null) return /^zod(?:\/|$)/.test(specifier) ? null : 'contractsPackage';
  return isIn(inside, 'contracts') ? null : 'contractsLocal';
}

/** The message id for an import a module file must not have, or `null`. */
function moduleViolation(found) {
  const { specifier, file, folder, rest } = found;
  if (MODULE_API.test(specifier)) return null;
  if (specifier.startsWith('@aegis/')) return 'core';

  const target = resolveSpecifier(specifier, file);
  if (target !== null && target !== folder && !target.startsWith(`${folder}/`)) {
    return MODULE_TARGET.test(target) ? 'otherModule' : 'outside';
  }
  const inside = target?.slice(folder.length + 1);

  if ((rest === 'manifest.ts' || rest.startsWith('contracts/')) && !TEST_FILE.test(rest)) {
    return contractsViolation(found, target, inside);
  }
  return partViolation(found, target, inside);
}

/** `web/` and `server/` keep to their own side. */
function partViolation({ specifier, rest }, target, inside) {
  if (rest.startsWith('web/')) {
    if (target === null) return WEB_FORBIDDEN.test(specifier) ? 'webPackage' : null;
    return isIn(inside, 'server') ? 'webServer' : null;
  }
  return rest.startsWith('server/') && isIn(inside, 'web') ? 'serverWeb' : null;
}

/** The text of a string literal or a template without expressions, else `null`. */
function literalText(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  return null;
}

const isTypeOnly = node =>
  node.importKind === 'type' ||
  node.exportKind === 'type' ||
  (node.specifiers?.length > 0 &&
    node.specifiers.every(s => s.importKind === 'type' || s.exportKind === 'type'));

export const moduleBoundaries = {
  meta: {
    type: 'problem',
    messages: {
      coreImportsModule: 'Core must not import a module: "{{specifier}}".',
      otherModule: 'A module must not import another module: "{{specifier}}".',
      outside: 'A module must not import a file outside its own folder: "{{specifier}}".',
      core: 'A module uses core only through @aegis/module-api: "{{specifier}}".',
      dynamic: 'A module must import with a literal path: "{{specifier}}".',
      manifestRuntime: 'manifest.ts may only import types: "{{specifier}}".',
      contractsPackage: 'Module contracts may use no package but zod: "{{specifier}}".',
      contractsLocal: 'Module contracts may import only from contracts/: "{{specifier}}".',
      webPackage: 'Module web code must not import a server package: "{{specifier}}".',
      webServer: 'Module web code must not import server code: "{{specifier}}".',
      serverWeb: 'Module server code must not import web code: "{{specifier}}".',
    },
    schema: [],
  },
  create(context) {
    const file = path.relative(context.cwd, context.filename).replaceAll('\\', '/');
    const moduleFile = MODULE_FILE.exec(file);
    if (!moduleFile && !/^(?:apps|libs)\//.test(file)) return {};
    const [, id, rest] = moduleFile ?? [];
    const folder = moduleFile ? file.slice(0, -rest.length - 1) : '';

    // shortcut: a computed import() path in core is not resolved; add a check if core ever builds paths to import.
    const check = (node, source, typeOnly = false) => {
      const specifier = literalText(source);
      let messageId = null;
      if (specifier === null) {
        if (id) messageId = 'dynamic';
      } else if (id) {
        messageId = moduleViolation({ specifier, typeOnly, file, folder, rest });
      } else {
        // `import.meta.glob` patterns may be negated.
        const target = resolveSpecifier(specifier.replace(/^!/, ''), file);
        if (target && MODULE_TARGET.test(target)) messageId = 'coreImportsModule';
      }
      if (messageId) {
        const data = { specifier: specifier ?? context.sourceCode.getText(source) };
        context.report({ node, messageId, data });
      }
    };
    const checkDeclaration = node => {
      if (node.source) check(node, node.source, isTypeOnly(node));
    };

    return {
      ImportDeclaration: checkDeclaration,
      ExportNamedDeclaration: checkDeclaration,
      ExportAllDeclaration: checkDeclaration,
      ImportExpression: node => check(node, node.source),
      TSImportType: node => check(node, node.source ?? node.argument.literal, true),
      TSExternalModuleReference: node => check(node, node.expression),
      CallExpression(node) {
        const { callee } = node;
        if (callee.type === 'Identifier' && callee.name === 'require') {
          check(node, node.arguments[0]);
        } else if (
          callee.type === 'MemberExpression' &&
          callee.object.type === 'MetaProperty' &&
          callee.property.name?.startsWith('glob')
        ) {
          const [patterns] = node.arguments;
          const list = patterns?.type === 'ArrayExpression' ? patterns.elements : [patterns];
          for (const pattern of list) check(node, pattern);
        }
      },
    };
  },
};
