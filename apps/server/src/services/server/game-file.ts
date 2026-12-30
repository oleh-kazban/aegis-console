import fs from 'node:fs';

import { configPathError } from './config-atomic-writer';
import { safeLstat } from './server-path-safety';

/**
 * Game files are read as latin1, one character per byte, so that lines Aegis does not touch are
 * written back unchanged whatever their encoding. `null` when the file does not exist.
 */
export function readGameFile(filePath: string, fileName: string): string | null {
  const lstat = safeLstat(filePath);
  if (!lstat.exists) {
    return null;
  }
  if (lstat.stat.isSymbolicLink() || !lstat.stat.isFile()) {
    throw configPathError(
      'notRegularFile',
      `Target game file '${fileName}' must be a regular non-symlink file.`,
      fileName,
    );
  }
  return fs.readFileSync(filePath, 'latin1');
}

/** The kept bytes of a game file followed by new UTF-8 text. */
export function appendToGameFile(base: string, text: string): Buffer {
  return Buffer.concat([Buffer.from(base, 'latin1'), Buffer.from(text, 'utf8')]);
}

/** UTF-8 display text of a value read with `readGameFile`. */
export function decodeGameText(value: string): string {
  return Buffer.from(value, 'latin1').toString('utf8');
}
