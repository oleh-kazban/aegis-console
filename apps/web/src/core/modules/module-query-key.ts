/**
 * Key of cached module data for one server; a module passes its id as the first part. Core reloads
 * everything under `moduleQueryKey(serverId)` when module state, mods or server settings change.
 */
export function moduleQueryKey(serverId: string, ...parts: readonly unknown[]) {
  return ['module-data', serverId, ...parts] as const;
}
