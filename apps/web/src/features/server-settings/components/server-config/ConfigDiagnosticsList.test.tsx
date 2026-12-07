import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ConfigDiagnosticDto } from '@aegis/api-contracts';
import {
  restoreEnglish,
  switchToUkrainianTestBundle,
} from '@aegis/web/core/i18n/__fixtures__/uk-test-bundle';

import { ConfigDiagnosticsList } from './ConfigDiagnosticsList';

// Q-1 (decided): diagnostics are translated by code with the key
// serverSettings.config.diagnostics.messages.<code>. The DTO carries no params, so the key
// text has no interpolation; a code without a key keeps the server's diagnostic.message.

afterEach(async () => {
  await act(async () => {
    await restoreEnglish();
  });
});

function diagnostic(code: string, message: string): ConfigDiagnosticDto {
  const value = { severity: 'error', code, message, line: 3, column: 1, endLine: 3, endColumn: 4 };
  // A code from a newer server than this client knows, so it is not in the enum type.
  return value as ConfigDiagnosticDto;
}

function renderList(diagnostics: readonly ConfigDiagnosticDto[]) {
  render(<ConfigDiagnosticsList diagnostics={diagnostics} isServerResult onSelectLine={vi.fn()} />);
}

describe('ConfigDiagnosticsList messages', () => {
  it('shows the server message in en-US', () => {
    renderList([diagnostic('NESTED_ARRAY_UNSUPPORTED', 'Nested arrays are not supported')]);

    expect(screen.getByText('Nested arrays are not supported')).toBeInTheDocument();
  });

  it('shows the dictionary text for a translated diagnostic code', async () => {
    await act(async () => {
      await switchToUkrainianTestBundle({
        serverSettings: {
          config: { diagnostics: { messages: { NESTED_ARRAY_UNSUPPORTED: 'uk-nested' } } },
        },
      });
    });

    renderList([diagnostic('NESTED_ARRAY_UNSUPPORTED', 'Nested arrays are not supported')]);

    expect(screen.getByText('uk-nested')).toBeInTheDocument();
    expect(screen.queryByText('Nested arrays are not supported')).not.toBeInTheDocument();
  });

  it('falls back to the server message for an unknown diagnostic code', async () => {
    await act(async () => {
      await switchToUkrainianTestBundle({
        serverSettings: {
          config: { diagnostics: { messages: { NESTED_ARRAY_UNSUPPORTED: 'uk-nested' } } },
        },
      });
    });

    renderList([diagnostic('FUTURE_CODE', 'A newer server check failed')]);

    expect(screen.getByText('A newer server check failed')).toBeInTheDocument();
  });
});
