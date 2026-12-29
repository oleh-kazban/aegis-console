import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  restoreEnglish,
  switchToUkrainianTestBundle,
} from '@aegis/web/core/i18n/__fixtures__/uk-test-bundle';

import { FlavorText } from './FlavorText';

// R-STR-1 (docs-internal/product/translations.md): flavor titles and subtitles come from the dictionary
// (flavor.items.<id>.title / subTitle); flavor-text.data.ts keeps the ids.

const UK_FLAVOR = {
  flavor: {
    items: {
      1: { title: 'Виживай. Будуй. Повторюй.', subTitle: 'Кожен світ починається з кроку.' },
    },
  },
};

afterEach(async () => {
  await act(async () => {
    await restoreEnglish();
  });
});

describe('FlavorText language', () => {
  it('shows the English text of the first item in English', () => {
    render(<FlavorText />);

    expect(screen.getByText('Survive. Build. Repeat.')).toBeInTheDocument();
    expect(screen.getByText('Every world begins with a single step.')).toBeInTheDocument();
  });

  it('shows the dictionary text of the first item in another language', async () => {
    await act(async () => {
      await switchToUkrainianTestBundle(UK_FLAVOR);
    });

    render(<FlavorText variant="hero" />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Виживай. Будуй. Повторюй.',
    );
    expect(screen.getByText('Кожен світ починається з кроку.')).toBeInTheDocument();
  });

  it('changes the visible text when the language changes', async () => {
    render(<FlavorText />);

    await act(async () => {
      await switchToUkrainianTestBundle(UK_FLAVOR);
    });

    expect(screen.getByText('Виживай. Будуй. Повторюй.')).toBeInTheDocument();
    expect(screen.queryByText('Survive. Build. Repeat.')).not.toBeInTheDocument();
  });
});
