import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LogViewer } from './LogViewer';

describe('LogViewer rows without line numbers', () => {
  it('renders rows whose line numbers are all missing, such as only separators', () => {
    render(
      <LogViewer
        ariaLabel="Search results"
        lines={['— Switched to new.RPT —']}
        lineNumbers={[null]}
        separatorIndices={new Set([0])}
        following={false}
      />,
    );

    expect(screen.getByRole('separator', { name: '— Switched to new.RPT —' })).toBeInTheDocument();
    expect(document.querySelector('[data-line]')).not.toBeInTheDocument();
  });
});
