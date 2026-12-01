export type PathViolation = 'LENGTH' | 'NULL_BYTE' | 'TRAVERSAL' | 'INVALID_CHARS';

export const MAX_PATH_LENGTH = 512;

/** True when a segment is `..` (or only dots and spaces). A name such as `my..mods` is fine. */
export function hasTraversalSegment(value: string): boolean {
  // A segment of only dots and spaces (`..`, `...`, `.. `) can mean the parent directory on Windows. A lone `.` is harmless.
  return value.split(/[\\/]+/).some(segment => segment !== '.' && /^[. ]+$/.test(segment));
}

/** Colons are allowed only in a Windows drive prefix (`C:`). */
export function hasInvalidColon(value: string): boolean {
  const colonIndex = value.indexOf(':');
  if (colonIndex === -1) return false;
  return !(colonIndex === 1 && /^[a-zA-Z]/.test(value) && value.indexOf(':', 2) === -1);
}

/** The first lexical rule a path breaks, or null. The caller trims the input if it wants to. */
export function findPathViolation(value: string): PathViolation | null {
  if (value.length < 1 || value.length > MAX_PATH_LENGTH) return 'LENGTH';
  if (value.includes('\0')) return 'NULL_BYTE';
  if (hasTraversalSegment(value)) return 'TRAVERSAL';
  if (/[<>"|?*]/.test(value) || Array.from(value).some(c => c.charCodeAt(0) < 32)) {
    return 'INVALID_CHARS';
  }
  return null;
}

/** Contract messages. The server maps them to field error codes by substring (`api-error.ts`). */
export const PATH_VIOLATION_MESSAGES: Record<PathViolation, string> = {
  LENGTH: `Path length must be between 1 and ${MAX_PATH_LENGTH} characters`,
  NULL_BYTE: 'Null bytes are forbidden',
  TRAVERSAL: 'Path traversal (..) is not permitted',
  INVALID_CHARS: 'Path contains invalid filesystem characters',
};
