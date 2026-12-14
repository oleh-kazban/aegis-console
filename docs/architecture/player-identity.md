# Player identity

|              |                                                                        |
| :----------- | :--------------------------------------------------------------------- |
| **Status**   | Implemented; the RPT line is _not verified_ against an unmodded server |
| **Audience** | Maintainers and AI agents                                              |

Decision record for `DSM-00201`: how Aegis gets the Steam64 and DayZ IDs of players.

## Context

BattlEye RCON `players` gives a slot, name, IP, ping and BattlEye GUID. `whitelist.txt` takes a Steam64 or a Bohemia UID, which RCON does not give. The engine log (RPT) holds a line with the Steam64 when a player has connected.

## Decision

- Aegis reads the Steam64 from the RPT line `HH:MM:SS.mmm Player "<name>" (steamID=<17 digits> pos=<x, y, z>) is connected`.
- It derives the other IDs: BattlEye GUID = md5 of `BE` and the Steam64 as a little-endian uint64; Bohemia UID = base64url of the sha256 of the decimal Steam64, with `=`. Both matched every identity in the logs of one real server. The derivation is one way.
- Stored players are keyed by GUID, so a log sighting and an RCON sighting of one player are one record.
- `server_console.log`, ADM, script and mod logs are not read. `server_console.log` holds the RCON password in plain text.

## Rules

- A name is chosen by the player. Only a line that matches the whole format, from its timestamp to its end, counts. A line over 512 characters is ignored.
- RPT lines carry a time of day only. The date starts from the file name; a drop of more than 12 hours means the next day. Times are read in the host's local time.
- Only regular `.RPT` files with a date in the name, changed in the last 90 days, are read. Symlinks are skipped. A cursor per file (`server_rpt_cursors`) makes each line be read once.
- A player who was only seen in a log has no IP and is not online.
- A player who is not seen for 90 days is deleted. `bans.txt` and `whitelist.txt` are not touched.

## Limits

- Without the line, a player has no Steam64 or Bohemia UID. Whether the line comes from the base game or from a mod is not known.
- The line appears when the player has spawned, not at connect. How soon the engine flushes it to disk is not measured.
- A name with a line break could forge a whole line. Whether the engine allows that is not known. The effect is a wrong stored player, never a command or a file write.
