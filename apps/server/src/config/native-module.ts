const NATIVE_LOAD_PATTERN =
  /NODE_MODULE_VERSION|better_sqlite3\.node|Could not locate the bindings file/;

/** Returns the operator message when the error is a native-module load failure, else null. */
export function nativeModuleLoadMessage(
  error: unknown,
  nodeVersion: string = process.version,
): string | null {
  if (!(error instanceof Error)) return null;
  const code = (error as NodeJS.ErrnoException).code;
  if (code !== 'ERR_DLOPEN_FAILED' && !NATIVE_LOAD_PATTERN.test(error.message)) return null;
  return `Aegis cannot load the SQLite native module (better-sqlite3) on Node ${nodeVersion}. Run "pnpm rebuild better-sqlite3" and start again.`;
}
