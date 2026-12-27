import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { config, z } from 'zod';

// The policy forbids eval: any `Function(...)` call from here on would be reported by the browser.
const evalProbe = vi.fn(() => {
  throw new EvalError('blocked by Content-Security-Policy');
});
vi.stubGlobal('Function', evalProbe);

await import('./zod-jitless');

describe('Zod under the Content-Security-Policy (AC-4)', () => {
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('turns off compiled parsers', () => {
    expect(config().jitless).toBe(true);
  });

  it('builds and parses an object schema without trying eval', () => {
    const schema = z.object({ name: z.string() });

    expect(schema.parse({ name: 'a' })).toEqual({ name: 'a' });
    expect(evalProbe).not.toHaveBeenCalled();
  });

  it('is the first import of the app entry, ahead of every module that builds a schema', () => {
    const main = readFileSync(path.join(import.meta.dirname, '../main.tsx'), 'utf8');

    expect(/^import\b.*$/m.exec(main)?.[0]).toBe("import './core/zod-jitless';");
  });
});
