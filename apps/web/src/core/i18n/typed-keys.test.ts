import { describe, expect, it } from 'vitest';

import { i18n } from './index';

// R-STR-3 (docs-internal/product/translations.md): keys are typed, so a missing key fails `pnpm typecheck`.
// This file is checked by `tsc -p apps/web/tsconfig.spec.json`: while `t` accepts any string, the
// expect-error directive below is unused and typecheck fails; with typed keys it compiles.

describe('typed translation keys (R-STR-3)', () => {
  it('compiles and resolves a key of the catalogue', () => {
    expect(i18n.t('ui.loader.label')).toBe('Loading...');
  });

  it('rejects a key that is not in the catalogue at compile time', () => {
    // @ts-expect-error R-STR-3: an unknown key must be a type error.
    const text: string = i18n.t('no.such.key');

    expect(text).toBe('no.such.key');
  });
});
