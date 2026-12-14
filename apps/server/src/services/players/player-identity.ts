/** The identifiers DayZ and BattlEye derive from a Steam64 ID. The derivation is one way. */
import { createHash } from 'node:crypto';

/** BattlEye GUID: md5 of `BE` followed by the Steam64 as a little-endian uint64. */
export function guidFromSteam64(steam64: string): string {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(steam64));
  // BattlEye defines the GUID as an md5: an identifier, not a protection.
  // eslint-disable-next-line sonarjs/hashing
  return createHash('md5').update('BE').update(bytes).digest('hex');
}

/** Bohemia UID: base64url of the sha256 of the decimal Steam64, with its padding. */
export function uidFromSteam64(steam64: string): string {
  return `${createHash('sha256').update(steam64).digest('base64url')}=`;
}
