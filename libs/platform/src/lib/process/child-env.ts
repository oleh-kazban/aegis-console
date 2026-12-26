/** Aegis secrets that a third-party binary has no use for and must not inherit. */
const AEGIS_SECRET_ENV_KEYS: ReadonlySet<string> = new Set([
  'STEAM_VAULT_KEY',
  'DSM_VAULT_KEY',
  'SESSION_SECRET',
  'DSM_ADMIN_PASSWORD',
]);

/** A copy of the process environment without the Aegis secrets. */
export function childProcessEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  // Windows names ignore case, so `steam_vault_key` is the same secret; the copy keeps its casing.
  for (const key of Object.keys(env)) {
    if (AEGIS_SECRET_ENV_KEYS.has(key.toUpperCase())) delete env[key];
  }
  return env;
}
