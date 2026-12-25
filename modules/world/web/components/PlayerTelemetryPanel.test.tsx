// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { TacticalPlayerDto } from '../../contracts';
import { player } from '../__fixtures__/world';

import { PlayerTelemetryPanel } from './PlayerTelemetryPanel';

import '@aegis/module-api/web/testing';

function setup(over: Partial<TacticalPlayerDto> = {}) {
  const onFocus = vi.fn();
  const onClose = vi.fn();
  render(<PlayerTelemetryPanel player={player(over)} onFocus={onFocus} onClose={onClose} />);
  return { onFocus, onClose };
}

describe('PlayerTelemetryPanel', () => {
  it('shows name, rounded position, altitude and heading', () => {
    setup({ x: 10.4, z: 20.6, y: 5.2, heading: 91.5 });
    expect(screen.getByText('Survivor One')).toBeInTheDocument();
    expect(screen.getByText('10, 21 · Alt 5 m · 92°')).toBeInTheDocument();
  });

  it('omits altitude and heading when unknown', () => {
    setup({ x: 1, z: 2, y: null, heading: null });
    expect(screen.getByText('1, 2')).toBeInTheDocument();
  });

  it('fires locate and close', () => {
    const { onFocus, onClose } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Center on player' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close inspector' }));
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows no vitals section without vitals', () => {
    setup();
    expect(screen.queryByText('Vitals')).not.toBeInTheDocument();
  });

  it('shows rounded vitals and status badges', () => {
    setup({
      health: 40.4,
      blood: 5000,
      energy: 100,
      water: 800,
      bleedingSources: 2,
      unconscious: true,
      alive: false,
    });
    expect(screen.getByText('Vitals')).toBeInTheDocument();
    expect(screen.getByText('40')).toBeInTheDocument();
    expect(screen.getByText('5000')).toBeInTheDocument();
    expect(screen.getByText('Dead')).toBeInTheDocument();
    expect(screen.getByText('Unconscious')).toBeInTheDocument();
    expect(screen.getByText('Bleeding ×2')).toBeInTheDocument();
  });

  it('shows items in hands and vehicle', () => {
    setup({ itemInHands: 'Axe', vehicleType: 'Truck' });
    expect(screen.getByText('Axe')).toBeInTheDocument();
    expect(screen.getByText('Truck')).toBeInTheDocument();
  });

  it('shows no afflictions message for an empty Terje record', () => {
    setup({ terje: {} });
    expect(screen.getByText('No active afflictions')).toBeInTheDocument();
    expect(screen.getAllByText('Lv 0')).toHaveLength(3);
  });

  it('lists every Terje affliction and the radiation value', () => {
    setup({
      terje: {
        mindLevel: 2,
        painLevel: 1,
        radiationLevel: 1,
        radiationValue: 7,
        zVirusLevel: 1,
        sepsisLevel: 2,
        poisonLevel: 3,
        overdoseLevel: 1,
        biohazardLevel: 1,
        influenzaLevel: 2,
        hematomas: 2,
        contusion: true,
      },
    });
    for (const text of [
      'Z-Virus Lv1',
      'Sepsis Lv2',
      'Poison Lv3',
      'Overdose Lv1',
      'Biohazard Lv1',
      'Influenza Lv2',
      'Hematomas ×2',
      'Contusion',
      'Lv 1 (7)',
    ]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByText('No active afflictions')).not.toBeInTheDocument();
  });
});
