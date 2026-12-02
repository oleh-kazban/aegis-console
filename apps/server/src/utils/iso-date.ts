export function toIso(date: Date): string {
  return date.toISOString();
}

export function toIsoOrNull(date: Date | null): string | null {
  return date ? date.toISOString() : null;
}

// A milliseconds value stored as seconds lands beyond year 9999, which has no valid ISO form.
export function toSafeIso(date: Date): string {
  if (date.getUTCFullYear() > 9999) {
    return new Date(Math.floor(date.getTime() / 1000)).toISOString();
  }
  return date.toISOString();
}
