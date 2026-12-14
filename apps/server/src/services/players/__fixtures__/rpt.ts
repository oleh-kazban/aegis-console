// RPT lines in the shape seen in real logs, with made-up names, IDs and positions.

export const STEAM_ALICE = '76561198000000001';
export const STEAM_BOB = '76561198000000002';
export const STEAM_CARA = '76561198000000003';

/** Derived from the Steam64 IDs above, computed outside the code under test. */
export const ALICE_GUID = '77c8f104322269b21fa015c5ed6977f8';
export const ALICE_UID = 'F-bFI9I7fZCOna700tjPMHdAujllgWJwcr6VGoYrJvE=';
export const BOB_GUID = 'ce9f035e4564f50fee670651e63d6e50';
export const BOB_UID = 'e9O13H01aY6sR2UNIIlSjFYZxWYClNMcfAyeLWD-IZA=';

export const connectLine = (time: string, name: string, steam64: string) =>
  `${time} Player "${name}" (steamID=${steam64} pos=<100.5, 2.1, 200.7>) is connected`;

export const rptName = (stamp: string) => `DayZServer_x64_${stamp}.RPT`;

/** A failed database write as drizzle reports it: the message carries the query parameters. */
export const failedWrite = () =>
  Object.assign(
    new Error('Failed query: insert into "server_players"\nparams: Survivor One,192.0.2.10'),
    { cause: { code: 'SQLITE_BUSY' } },
  );
