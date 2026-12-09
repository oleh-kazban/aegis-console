import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

const POLL_INTERVAL_MS = 200;
const MAX_READ_BYTES = 64 * 1024;

interface TailedFile {
  file: string;
  offset: number;
  decoder: StringDecoder;
}

/**
 * SteamCMD's own log. On Linux SteamCMD runs with HOME=<binary dir>, so the log is expected in
 * <binary dir>/Steam/logs (unverified); the Windows layout is also tailed there in case it applies.
 */
export function steamCmdLogFiles(binaryPath: string): string[] {
  const dir = path.dirname(binaryPath);
  const windowsLog = path.join(dir, 'logs', 'console_log.txt');
  return process.platform === 'linux'
    ? [path.join(dir, 'Steam', 'logs', 'console_log.txt'), windowsLog]
    : [windowsLog];
}

function fileSize(file: string): number | null {
  try {
    return fs.statSync(file).size;
  } catch {
    return null;
  }
}

function readNew(entry: TailedFile): string {
  const size = fileSize(entry.file);
  if (size === null) return '';
  // A smaller file was truncated or rotated; its content is new.
  if (size < entry.offset) entry.offset = 0;
  if (size === entry.offset) return '';
  const buffer = Buffer.alloc(Math.min(size - entry.offset, MAX_READ_BYTES));
  let fd: number | undefined;
  try {
    fd = fs.openSync(entry.file, 'r');
    const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, entry.offset);
    entry.offset += bytesRead;
    return entry.decoder.write(buffer.subarray(0, bytesRead));
  } catch {
    return '';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * Polls SteamCMD's log files for text written after this call. SteamCMD appends to them across
 * runs, so each starts at its size now; a file missing now is read from its start once it appears.
 * Over a pipe on Windows SteamCMD flushes standard output only at exit, while the log is written
 * at once. Returns the function that stops the tail.
 */
export function startSteamCmdLogTail(
  binaryPath: string,
  onText: (text: string) => void,
): () => void {
  const entries: TailedFile[] = steamCmdLogFiles(binaryPath).map(file => ({
    file,
    offset: fileSize(file) ?? 0,
    decoder: new StringDecoder('utf8'),
  }));
  const timer = setInterval(() => {
    for (const entry of entries) {
      const text = readNew(entry);
      if (text) onText(text);
    }
  }, POLL_INTERVAL_MS);
  return () => clearInterval(timer);
}
