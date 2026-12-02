import fs from 'node:fs';
import path from 'node:path';

export async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.promises.access(target);
    return true;
  } catch {
    // access() throws when the path is missing or not accessible.
    return false;
  }
}

/** The path itself, or its nearest existing ancestor. */
export async function nearestExisting(target: string): Promise<string> {
  let probeDir = target;
  while (!(await pathExists(probeDir))) {
    const parent = path.dirname(probeDir);
    if (parent === probeDir) break;
    probeDir = parent;
  }
  return probeDir;
}
