import type { DayZMapCanvasProps } from '../components/DayZMapCanvas';

/** Props of the last rendered map canvas stub, and how many times one was mounted. */
export const canvasProps: { current: DayZMapCanvasProps | null; mounts: number } = {
  current: null,
  mounts: 0,
};

export function resetCanvas() {
  canvasProps.current = null;
  canvasProps.mounts = 0;
}
