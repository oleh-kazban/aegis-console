import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { normalizeIssueFingerprint, summarizeLogFile } from './server-log-summary';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-log-summary-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const writeFile = (name: string, content: string) => {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, content);
  return { filePath, fileSize: fs.statSync(filePath).size };
};

describe('summarizeLogFile (Tier 2)', () => {
  it('normalizes timestamps, hex addresses, coordinates, and numeric IDs into one fingerprint', () => {
    const a = normalizeIssueFingerprint(
      '12:00:01.100 | ERROR | Entity 12345 at <4512.3, 10200.1, 12.4> ptr 0x7ff0a1b2',
    );
    const b = normalizeIssueFingerprint(
      '12:05:44.999 | ERROR | Entity 99887 at <100.0, 200.5, 3.2> ptr 0xdeadbeef',
    );
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.timestamp).toBe('12:00:01.100');
    expect(b.timestamp).toBe('12:05:44.999');
  });

  it('deduplicates repeated errors/warnings, captures Enforce stack frames, and sorts errors first by count', async () => {
    const content = [
      '10:00:00.000 SCRIPT    (W): Slow tick 45 ms',
      '10:00:01.000 SCRIPT    (E): NULL pointer to instance',
      "Class:      'PlayerBase'",
      'Stack trace:',
      'scripts/4_world/entities/manbase/playerbase.c:1234',
      '10:00:02.000 SCRIPT    (W): Slow tick 92 ms',
      '10:00:03.000 SCRIPT    (E): NULL pointer to instance',
      "Class:      'PlayerBase'",
      'scripts/4_world/entities/manbase/playerbase.c:1234',
      '10:00:04.000 SCRIPT    (W): Slow tick 110 ms',
    ].join('\n');
    const { filePath, fileSize } = writeFile('script_1.log', `${content}\n`);

    const res = await summarizeLogFile({ filePath, fileSize });

    expect(res.errorCount).toBe(2);
    expect(res.warningCount).toBe(3);
    expect(res.truncated).toBe(false);
    expect(res.issues).toHaveLength(2);

    // Errors sort ahead of warnings even when warnings have a higher count
    expect(res.issues[0]).toMatchObject({
      severity: 'error',
      count: 2,
      frame: 'scripts/4_world/entities/manbase/playerbase.c:1234',
      firstLineNumber: 2,
      lastLineNumber: 7,
      firstSeen: '10:00:01.000',
      lastSeen: '10:00:03.000',
    });
    expect(res.issues[1]).toMatchObject({
      severity: 'warning',
      count: 3,
      firstLineNumber: 1,
      lastLineNumber: 10,
      firstSeen: '10:00:00.000',
      lastSeen: '10:00:04.000',
    });
  });

  it('detects all five DayZ boot/crash diagnostic signatures (keeping latest occurrence per code)', async () => {
    const content = [
      '10:00:00 Missing addon @CF',
      '10:00:01 Wrong signature for file addons\\mod.pbo',
      '10:00:02 Can\'t compile "World" script module!',
      '10:00:03 Central Economy types.xml parse error at line 42',
      '10:00:04 Unhandled exception: Access Violation at 0x0000',
    ].join('\n');
    const { filePath, fileSize } = writeFile('server.RPT', `${content}\n`);

    const res = await summarizeLogFile({ filePath, fileSize });
    const codes = res.diagnostics.map(d => d.code).sort();
    expect(codes).toEqual([
      'bikey_mismatch',
      'ce_xml_error',
      'missing_addon',
      'native_crash',
      'script_compile_error',
    ]);
    expect(res.diagnostics.find(d => d.code === 'script_compile_error')?.lineNumber).toBe(3);
    expect(res.diagnostics.find(d => d.code === 'native_crash')?.lineNumber).toBe(5);
  });

  it('honors maxBytes truncation with exact 1-based line numbers and AbortSignal', async () => {
    const lines = Array.from(
      { length: 60 },
      (_, i) => `10:00:${String(i).padStart(2, '0')} ERROR: boom ${i + 1}`,
    );
    const { filePath, fileSize } = writeFile('big.RPT', `${lines.join('\n')}\n`);

    const truncated = await summarizeLogFile({
      filePath,
      fileSize,
      chunkBytes: 128,
      maxBytes: 256,
    });
    expect(truncated.truncated).toBe(true);
    expect(truncated.scannedBytes).toBeLessThan(fileSize);
    expect(truncated.issues[0]?.lastLineNumber).toBe(60);

    const abort = new AbortController();
    abort.abort();
    const aborted = await summarizeLogFile({ filePath, fileSize, signal: abort.signal });
    expect(aborted).toEqual({
      errorCount: 0,
      warningCount: 0,
      issues: [],
      diagnostics: [],
      truncated: true,
      scannedBytes: 0,
    });
  });
});
