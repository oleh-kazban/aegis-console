import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { SteamDiagnosticsResultDto } from '@aegis/api-contracts';

import { SteamDiagnosticsModal } from './SteamDiagnosticsModal';

const result = (connectionSuccess: boolean | null): SteamDiagnosticsResultDto => ({
  success: false,
  steamCmdValid: true,
  workshopPathWritable: true,
  workshopFreeBytes: 1,
  metaPathWritable: true,
  metaFreeBytes: 1,
  connectionSuccess,
  logs: [],
  timestamp: '2026-11-01T10:00:00.000Z',
});

const renderModal = (connectionSuccess: boolean | null) =>
  render(
    <SteamDiagnosticsModal
      isOpen
      isLoading={false}
      result={result(connectionSuccess)}
      onClose={vi.fn()}
    />,
  );

const NETWORK_TEXTS = ['Connected to Valve Public', 'Connection Failed', 'Not checked'];

describe('SteamDiagnosticsModal network card', () => {
  it.each([
    [true, 'Connected to Valve Public', 'text-[var(--color-success)]'],
    [false, 'Connection Failed', 'text-[var(--color-danger)]'],
    [null, 'Not checked', 'text-[var(--color-text-muted)]'],
  ] as const)(
    'shows only the matching state and icon colour for connectionSuccess %s',
    (connectionSuccess, text, iconClass) => {
      renderModal(connectionSuccess);

      for (const other of NETWORK_TEXTS.filter(t => t !== text)) {
        expect(screen.queryByText(other)).not.toBeInTheDocument();
      }
      expect(screen.getByText(text)).toBeInTheDocument();
      const icon = screen.getByText('Valve CM Network').parentElement?.querySelector('svg');
      expect(icon).toHaveClass(iconClass);
    },
  );
});
