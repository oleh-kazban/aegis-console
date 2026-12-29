import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { showToast } from '@aegis/ui';
import { App } from '@aegis/web/App';
import { i18n } from '@aegis/web/core/i18n';
import { authStorage } from '@aegis/web/features/auth/auth.storage';

// R-LNG-6 (docs-internal/product/translations.md): the app feeds the kit messages from the dictionary,
// so a language switch also changes kit text (here the toast close button).
// Assumed: dictionary keys mirror UiMessages under `ui.` (ui.toast.dismiss).

describe('App kit messages (R-LNG-6)', () => {
  beforeEach(() => {
    authStorage.clear();
    showToast.dismiss();
  });

  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('en-US');
    });
  });

  it('changes the kit toast text when the language changes', async () => {
    render(<App />);
    act(() => {
      showToast.success('Saved', 'Done.');
    });
    expect(await screen.findByRole('button', { name: 'Dismiss notification' })).toBeInTheDocument();

    i18n.addResourceBundle(
      'uk-UA',
      'translation',
      { ui: { toast: { dismiss: 'Закрити сповіщення' } } },
      true,
      true,
    );
    await act(async () => {
      await i18n.changeLanguage('uk-UA');
    });

    expect(
      await screen.findByRole('button', { name: 'Закрити сповіщення' }, { timeout: 1000 }),
    ).toBeInTheDocument();
  });
});
