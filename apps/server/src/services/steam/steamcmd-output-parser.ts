export interface LocalAppManifest {
  buildId: string | null;
  lastUpdated: Date | null;
}

export type SteamCmdProgressEvent =
  | { kind: 'workshop_start'; workshopId: string }
  | { kind: 'workshop_success'; workshopId: string; bytes?: number }
  | { kind: 'workshop_error'; workshopId: string; reason: string }
  | { kind: 'app_progress'; phase: string; percent: number }
  | { kind: 'app_success'; appId: string }
  | { kind: 'app_error'; appId: string; reason: string };

const WORKSHOP_START_RE = /Downloading item\s+(\d{1,20})\s*\.\.\./i;
const WORKSHOP_SUCCESS_RE =
  /Success\.\s*Downloaded item\s+(\d{1,20})\b(?:.*\((\d{1,15}) bytes\))?/i;
const WORKSHOP_ERROR_RE = /ERROR!\s*Download item\s+(\d{1,20})\s+failed\s*\(([^)]+)\)/i;
const APP_PROGRESS_RE =
  /Update state \([^)]{1,32}\) ([^,\r\n]{1,64}), progress: (\d{1,3}(?:\.\d{1,4})?)/i;
const APP_SUCCESS_RE = /Success!\s*App\s*['"]?(\d+)['"]?\s*fully installed/i;
const APP_ERROR_RE = /ERROR!\s*Failed to install app\s*['"]?(\d+)['"]?\s*\(([^)]+)\)/i;

function segmentBytes(rest: string): number | undefined {
  const next = rest.search(/Success\.|Downloading item|ERROR!/i);
  const text = /\((\d{1,15}) bytes\)/i.exec(next === -1 ? rest : rest.slice(0, next))?.[1];
  return text ? Number(text) : undefined;
}

/** Returns every Workshop start/success/error event in a line, ordered by position; other kinds as the single-event parser. */
export function parseSteamCmdProgressLines(line: string): SteamCmdProgressEvent[] {
  const found: { index: number; event: SteamCmdProgressEvent }[] = [];
  for (const m of line.matchAll(new RegExp(WORKSHOP_START_RE.source, 'gi'))) {
    if (m[1]) found.push({ index: m.index, event: { kind: 'workshop_start', workshopId: m[1] } });
  }
  for (const m of line.matchAll(/Success\.\s*Downloaded item\s+(\d{1,20})\b/gi)) {
    if (!m[1]) continue;
    // Read bytes only from this item's segment, up to the next event anchor.
    const bytes = segmentBytes(line.slice(m.index + m[0].length));
    found.push({
      index: m.index,
      event: {
        kind: 'workshop_success',
        workshopId: m[1],
        ...(bytes !== undefined ? { bytes } : {}),
      },
    });
  }
  for (const m of line.matchAll(new RegExp(WORKSHOP_ERROR_RE.source, 'gi'))) {
    if (!m[1]) continue;
    found.push({
      index: m.index,
      event: {
        kind: 'workshop_error',
        workshopId: m[1],
        reason: (m[2] ?? 'Unknown error').trim(),
      },
    });
  }
  if (found.length > 0) return found.sort((a, b) => a.index - b.index).map(f => f.event);
  const single = parseSteamCmdProgressLine(line);
  return single ? [single] : [];
}

/** Parses one redacted SteamCMD stdout line into a typed download/update progress event. */
export function parseSteamCmdProgressLine(line: string): SteamCmdProgressEvent | null {
  const wsStart = WORKSHOP_START_RE.exec(line);
  if (wsStart?.[1]) {
    return { kind: 'workshop_start', workshopId: wsStart[1] };
  }

  const wsOk = WORKSHOP_SUCCESS_RE.exec(line);
  if (wsOk?.[1]) {
    const bytes = wsOk[2] ? Number(wsOk[2]) : undefined;
    return {
      kind: 'workshop_success',
      workshopId: wsOk[1],
      ...(bytes !== undefined ? { bytes } : {}),
    };
  }

  const wsErr = WORKSHOP_ERROR_RE.exec(line);
  if (wsErr?.[1]) {
    return {
      kind: 'workshop_error',
      workshopId: wsErr[1],
      reason: (wsErr[2] ?? 'Unknown error').trim(),
    };
  }

  const appProg = APP_PROGRESS_RE.exec(line);
  if (appProg?.[1] && appProg[2]) {
    const percent = Math.min(100, Math.max(0, Math.round(Number.parseFloat(appProg[2]))));
    return { kind: 'app_progress', phase: appProg[1].trim().toLowerCase(), percent };
  }

  const appOk = APP_SUCCESS_RE.exec(line);
  if (appOk?.[1]) {
    return { kind: 'app_success', appId: appOk[1] };
  }

  const appErr = APP_ERROR_RE.exec(line);
  if (appErr?.[1]) {
    return {
      kind: 'app_error',
      appId: appErr[1],
      reason: (appErr[2] ?? 'Unknown error').trim(),
    };
  }

  return null;
}

/** Parses `buildid` and `LastUpdated` from a local Steam `appmanifest_<appId>.acf` file. */
export function parseAppManifestAcf(content: string): LocalAppManifest {
  const buildMatch = /"buildid"\s+"(\d+)"/i.exec(content);
  const updatedMatch = /"LastUpdated"\s+"(\d+)"/i.exec(content);
  const updatedSec = updatedMatch?.[1] ? Number.parseInt(updatedMatch[1], 10) : Number.NaN;
  return {
    buildId: buildMatch?.[1] ?? null,
    lastUpdated: Number.isFinite(updatedSec) && updatedSec > 0 ? new Date(updatedSec * 1000) : null,
  };
}

interface VdfScanState {
  depth: number;
  branchesDepth: number;
  targetDepth: number;
  pendingSection: string | null;
}

function stepVdfBrace(state: VdfScanState, token: '{' | '}', targetBranch: string): void {
  if (token === '{') {
    state.depth += 1;
    if (state.pendingSection === 'branches' && state.branchesDepth === -1) {
      state.branchesDepth = state.depth;
    } else if (
      state.branchesDepth !== -1 &&
      state.depth === state.branchesDepth + 1 &&
      state.pendingSection === targetBranch
    ) {
      state.targetDepth = state.depth;
    }
    state.pendingSection = null;
    return;
  }

  if (state.depth === state.targetDepth) state.targetDepth = -1;
  if (state.depth === state.branchesDepth) state.branchesDepth = -1;
  state.depth = Math.max(0, state.depth - 1);
  state.pendingSection = null;
}

/**
 * Extracts `depots.branches.<branch>.buildid` from SteamCMD `+app_info_print <appId>` VDF output.
 * Walks brace depth line-by-line to stay immune to multiline regex backtracking.
 */
export function parseAppInfoBuildId(output: string, branch = 'public'): string | null {
  const targetBranch = branch.toLowerCase();
  const state: VdfScanState = {
    depth: 0,
    branchesDepth: -1,
    targetDepth: -1,
    pendingSection: null,
  };

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line === '{' || line === '}') {
      stepVdfBrace(state, line, targetBranch);
      continue;
    }

    const sectionMatch = /^"([^"]+)"$/.exec(line);
    if (sectionMatch?.[1]) {
      state.pendingSection = sectionMatch[1].toLowerCase();
      continue;
    }

    state.pendingSection = null;
    if (state.targetDepth !== -1 && state.depth === state.targetDepth) {
      const kv = /^"buildid"\s+"(\d+)"$/i.exec(line);
      if (kv?.[1]) return kv[1];
    }
  }

  return null;
}
