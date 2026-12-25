import { useEffect } from 'react';

import type { DayZMapCanvasProps } from '../components/DayZMapCanvas';

import { canvasProps } from './canvas-state';

/** Stands in for the Leaflet canvas in view tests; records the props the view hands to the map. */
export function CanvasStub(props: DayZMapCanvasProps) {
  useEffect(() => {
    canvasProps.current = props;
  });
  useEffect(() => {
    canvasProps.mounts += 1;
  }, []);
  return <div data-testid="map-canvas-stub">{props.pack.id}</div>;
}
