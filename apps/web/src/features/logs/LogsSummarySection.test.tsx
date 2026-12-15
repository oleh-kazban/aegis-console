import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ServerLogSummaryResponseDto } from '@aegis/api-contracts';

import { LogsSummarySection } from './LogsSummarySection';

const FILE = { name: 'x.RPT', size: 1, modifiedAt: '2026-11-17T12:00:00.000Z' };

const summary = (overrides: Partial<ServerLogSummaryResponseDto>): ServerLogSummaryResponseDto => ({
  kind: 'rpt',
  file: FILE,
  errorCount: 0,
  warningCount: 0,
  issues: [],
  diagnostics: [],
  truncated: false,
  scannedBytes: 2048,
  ...overrides,
});

const issue = (overrides: Partial<ServerLogSummaryResponseDto['issues'][number]>) => ({
  fingerprint: 'error:a',
  severity: 'error' as const,
  sample: 'SCRIPT (E): boom',
  frame: null,
  searchHint: 'boom',
  count: 3,
  firstLineNumber: 4,
  lastLineNumber: 9,
  firstSeen: null,
  lastSeen: null,
  ...overrides,
});

describe('LogsSummarySection (AC-3)', () => {
  it('renders nothing without a summary or without a file', () => {
    const { container, rerender } = render(
      <LogsSummarySection summary={undefined} onInspect={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(<LogsSummarySection summary={summary({ file: null })} onInspect={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('passes the hint and severity of a boot fault to the inspector', () => {
    const onInspect = vi.fn();
    render(
      <LogsSummarySection
        summary={summary({
          diagnostics: [
            {
              code: 'native_crash',
              severity: 'error',
              lineNumber: 7,
              line: 'Access Violation',
              searchHint: 'Access Violation',
            },
          ],
        })}
        onInspect={onInspect}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Inspect' }));

    expect(onInspect).toHaveBeenCalledWith('Access Violation', 'error');
  });

  it('shows the line range and the time range of a grouped issue', () => {
    render(
      <LogsSummarySection
        summary={summary({
          errorCount: 3,
          issues: [issue({ firstSeen: '10:00:00', lastSeen: '10:05:00', frame: 'scripts/a.c:1' })],
        })}
        onInspect={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /issues summary/i }));

    expect(screen.getByText('Lines 4–9 · 10:00:00 – 10:05:00')).toBeInTheDocument();
    expect(screen.getByText('scripts/a.c:1')).toBeInTheDocument();
  });

  it('shows a single time when the first and last sighting are the same', () => {
    render(
      <LogsSummarySection
        summary={summary({
          errorCount: 1,
          issues: [
            issue({
              firstLineNumber: 5,
              lastLineNumber: 5,
              firstSeen: '10:00:00',
              lastSeen: '10:00:00',
            }),
          ],
        })}
        onInspect={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /issues summary/i }));

    expect(screen.getByText('Line 5 · 10:00:00')).toBeInTheDocument();
  });

  it('shows only the line numbers when an issue has no time stamps', () => {
    render(
      <LogsSummarySection
        summary={summary({ errorCount: 3, issues: [issue({})] })}
        onInspect={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /issues summary/i }));

    expect(screen.getByText('Lines 4–9')).toBeInTheDocument();
  });

  it('says when the summary covers only part of a large file', () => {
    render(
      <LogsSummarySection
        summary={summary({
          errorCount: 1,
          truncated: true,
          scannedBytes: 2048,
          issues: [issue({})],
        })}
        onInspect={vi.fn()}
      />,
    );

    expect(screen.getByText(/2(\.0)? KB/)).toBeInTheDocument();
  });
});
