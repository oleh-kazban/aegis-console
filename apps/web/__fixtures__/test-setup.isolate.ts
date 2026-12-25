import { vi } from 'vitest';

// The listed modules' web parts import core. Setup files load before a spec's `vi.mock`, so drop
// what `test-setup.ts` cached and register the dictionaries again on fresh instances.
const { modules } = await vi.importActual<typeof import('../src/modules.generated')>(
  '../src/modules.generated',
);
vi.resetModules();
const { registerWebModules } = await import('../src/core/modules/register-modules');
await import('../src/core/i18n');
registerWebModules(modules);
