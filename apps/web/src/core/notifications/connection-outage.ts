let connectionToastShown = false;

export function isConnectionToastShown(): boolean {
  return connectionToastShown;
}

export function markConnectionToastShown(): void {
  connectionToastShown = true;
}

export function resetConnectionOutage(): void {
  connectionToastShown = false;
}
