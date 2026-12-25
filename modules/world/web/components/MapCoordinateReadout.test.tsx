// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MapCoordinateReadout } from './MapCoordinateReadout';

import '@aegis/module-api/web/testing';

describe('MapCoordinateReadout', () => {
  it('shows the hint without coordinates', () => {
    render(<MapCoordinateReadout coords={null} copied={false} />);
    expect(screen.getByText(/Click to copy coordinates/)).toBeInTheDocument();
  });

  it('shows the cursor coordinates', () => {
    render(<MapCoordinateReadout coords={{ x: 120, z: 340 }} copied={false} />);
    expect(screen.getByText('X: 120 · Z: 340')).toBeInTheDocument();
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
  });

  it('confirms a copy', () => {
    render(<MapCoordinateReadout coords={{ x: 1, z: 2 }} copied />);
    expect(screen.getByText('Copied')).toBeInTheDocument();
  });
});
