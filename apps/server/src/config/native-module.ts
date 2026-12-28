const NATIVE_LOAD_PATTERN =
  /NODE_MODULE_VERSION|better_sqlite3\.node|Could not locate the bindings file/;

/** Returns the operator message when the error is a native-module load failure, else null. */
export function nativeModuleLoadMessage(
  error: unknown,
  nodeVersion: string = process.version,
  packaged: boolean = process.env.AEGIS_PACKAGE === '1',
): string | null {
  if (!(error instanceof Error)) return null;
  const code = (error as NodeJS.ErrnoException).code;
  if (code !== 'ERR_DLOPEN_FAILED' && !NATIVE_LOAD_PATTERN.test(error.message)) return null;
  const problem = `Aegis cannot load the SQLite native module (better-sqlite3) on Node ${nodeVersion}`;
  // A package has no pnpm, so it must not advise a rebuild.
  return packaged
    ? `${problem}: ${error.message}. The package is incomplete or does not fit this system. Unpack or build the package again.`
    : `${problem}. Run "pnpm rebuild better-sqlite3" and start again.`;
}
