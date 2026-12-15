import { Worker } from 'node:worker_threads';

import type { LogSearchMode } from '@aegis/api-contracts';

export class InvalidSearchRegexError extends Error {
  constructor(pattern: string, cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(`Invalid regular expression '${pattern}': ${detail}`);
    this.name = 'InvalidSearchRegexError';
  }
}

/** Matches a batch of lines. `null` means the regex ran out of time and was stopped. */
export interface LineMatcher {
  matchLines(lines: readonly string[], timeoutMs: number): Promise<boolean[] | null>;
  dispose(): void;
}

// The user regex runs here, not on the main thread, so a catastrophic pattern can be terminated.
const REGEX_WORKER_SOURCE = `
const { parentPort } = require('node:worker_threads');
parentPort.on('message', ({ pattern, flags, lines }) => {
  const regex = new RegExp(pattern, flags);
  parentPort.postMessage(lines.map(line => regex.test(line)));
});
`;

/** Creates the worker that runs the regex; tests inject their own. */
export type RegexWorkerFactory = () => Worker;

// Regex workers alive at once, across all searches; a search past the cap gets a truncated result.
const MAX_REGEX_WORKERS = 4;
let activeRegexWorkers = 0;

const createEvalWorker: RegexWorkerFactory = () =>
  new Worker(REGEX_WORKER_SOURCE, {
    eval: true,
    resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 },
  });

function createRegexMatcher(
  pattern: string,
  flags: string,
  createWorker: RegexWorkerFactory,
): LineMatcher {
  let worker: Worker | null = null;
  const drop = () => {
    if (!worker) return;
    worker = null;
    activeRegexWorkers -= 1;
  };
  return {
    matchLines(lines, timeoutMs) {
      if (!worker) {
        if (activeRegexWorkers >= MAX_REGEX_WORKERS) return Promise.resolve(null);
        worker = createWorker();
        activeRegexWorkers += 1;
      }
      const active = worker;
      return new Promise<boolean[] | null>((resolve, reject) => {
        const timer = setTimeout(
          () => {
            drop();
            active.removeAllListeners();
            void active.terminate();
            resolve(null);
          },
          Math.max(1, timeoutMs),
        );
        active.once('message', (matched: boolean[]) => {
          clearTimeout(timer);
          active.removeAllListeners('error');
          resolve(matched);
        });
        active.once('error', error => {
          clearTimeout(timer);
          drop();
          reject(error);
        });
        active.postMessage({ pattern, flags, lines });
      });
    },
    dispose() {
      void worker?.terminate();
      drop();
    },
  };
}

function createLiteralMatcher(test: (line: string) => boolean): LineMatcher {
  return {
    matchLines: lines => Promise.resolve(lines.map(test)),
    dispose: () => undefined,
  };
}

/**
 * Builds the text matcher. Literal modes run on the calling thread; regex mode validates the
 * pattern here (compiling never runs it) and matches in a terminable worker thread.
 */
export function buildLineMatcher(
  query: string,
  mode: LogSearchMode,
  caseSensitive: boolean,
  createWorker: RegexWorkerFactory = createEvalWorker,
): LineMatcher {
  if (query.length === 0) {
    return createLiteralMatcher(() => true);
  }
  if (mode === 'regex') {
    const flags = caseSensitive ? '' : 'i';
    try {
      new RegExp(query, flags);
    } catch (error) {
      throw new InvalidSearchRegexError(query, error);
    }
    return createRegexMatcher(query, flags, createWorker);
  }
  if (caseSensitive) {
    return createLiteralMatcher(line => line.includes(query));
  }
  const needle = query.toLowerCase();
  return createLiteralMatcher(line => line.toLowerCase().includes(needle));
}
