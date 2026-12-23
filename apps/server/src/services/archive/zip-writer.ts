import { Zip, ZipDeflate } from 'fflate';
import type { FileHandle } from 'node:fs/promises';

export interface ZipSource {
  name: string;
  modifiedAt: Date;
  /** Called when the entry is written, after every earlier entry is complete. */
  chunks: () => AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
}

const ZIP_MIN_DATE = new Date(1980, 0, 1);
const ZIP_MAX_DATE = new Date(2099, 11, 31);

function clampZipDate(date: Date): Date {
  if (date < ZIP_MIN_DATE) {
    return ZIP_MIN_DATE;
  }
  return date > ZIP_MAX_DATE ? ZIP_MAX_DATE : date;
}

/** Streams `sources` into `handle` as a zip32 archive, holding one chunk in memory at a time. */
export async function writeZip(handle: FileHandle, sources: readonly ZipSource[]): Promise<void> {
  const pending: Uint8Array[] = [];
  let zipError: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) {
      zipError = err;
    } else {
      pending.push(chunk);
    }
  });
  // fflate emits synchronously; writing after each push keeps memory bounded by one chunk.
  const flush = async (): Promise<void> => {
    if (zipError) {
      throw zipError;
    }
    for (const chunk of pending.splice(0)) {
      await handle.writeFile(chunk);
    }
  };

  for (const source of sources) {
    const entry = new ZipDeflate(source.name, { level: 6 });
    entry.mtime = clampZipDate(source.modifiedAt);
    zip.add(entry);
    for await (const chunk of source.chunks()) {
      entry.push(chunk, false);
      await flush();
    }
    entry.push(new Uint8Array(0), true);
    await flush();
  }
  zip.end();
  await flush();
}
