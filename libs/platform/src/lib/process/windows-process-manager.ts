import path from 'node:path';

import { BaseProcessManager, KILL_CONFIRM_TIMEOUT_MS } from './base-process-manager';
import { childProcessEnv } from './child-env';
import { spawnOrphan } from './orphan-launcher';
import {
  type KillResult,
  type ManagedProcess,
  type ProcessIdentity,
  ProcessKillError,
  ProcessSpawnError,
  type ProcessUsage,
  type SpawnSpec,
} from './process-manager.types';
import { nodeProcessSystem, type ProcessSystem } from './process-system';

const POWERSHELL_TIMEOUT_MS = 15_000;
const TASKKILL_TIMEOUT_MS = 15_000;
/** `taskkill` exit code when no process matches the PID. */
const TASKKILL_NOT_FOUND = 128;

/** Absolute paths to the System32 tools, so a hijacked PATH can never substitute them. */
export function windowsSystemTools(systemRoot = process.env['SystemRoot'] ?? 'C:\\Windows') {
  const system32 = path.win32.join(systemRoot, 'System32');
  return {
    powershell: path.win32.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    taskkill: path.win32.join(system32, 'taskkill.exe'),
  };
}

export interface WindowsProcessOptions {
  /** Spawn through a launcher that exits at once, so that ending Aegis's tree misses the process. */
  outliveParent?: boolean;
}

/**
 * Windows adapter. Processes are not bound to a Job Object, so they survive DSM restarts (D1);
 * trees are terminated with `taskkill /T /F`. Identity is the process creation time read through
 * CIM (`wmic` is deprecated and not used).
 */
export class WindowsProcessManager extends BaseProcessManager {
  constructor(
    system: ProcessSystem = nodeProcessSystem,
    private readonly tools = windowsSystemTools(),
    private readonly options: WindowsProcessOptions = {},
  ) {
    super(system);
  }

  override async spawn(spec: SpawnSpec): Promise<ManagedProcess> {
    if (!this.options.outliveParent) return super.spawn(spec);
    const pid = await spawnOrphan(this.system, spec, spec.env ?? childProcessEnv());
    const startedAt = new Date(this.system.now());
    // shortcut: a pid reused between the launcher's exit and this read would be taken for DayZ.
    const identity = await this.readIdentity(pid);
    if (!identity) {
      throw new ProcessSpawnError('SPAWN_EXITED_EARLY', `'${spec.executable}' exited immediately.`);
    }
    // No `exited`: without a parent there is no exit code; the pid poll detects the exit.
    return { identity, startedAt };
  }

  async readIdentity(pid: number): Promise<ProcessIdentity | null> {
    if (!Number.isInteger(pid) || pid <= 0) {
      return null;
    }
    // `pid` is a validated positive integer, so interpolating it into the filter is safe.
    const script = `$p = Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if ($p) { $p.CreationDate.ToUniversalTime().ToString('o') }`;
    const result = await this.system.execFile(
      this.tools.powershell,
      ['-NoProfile', '-NonInteractive', '-Command', script],
      POWERSHELL_TIMEOUT_MS,
    );
    if (result.code !== 0) {
      const reason = result.stderr.trim() || `exit code ${result.code ?? 'none'}`;
      throw new Error(`Failed to read the identity of process ${pid}: ${reason}`);
    }
    const created = result.stdout.trim();
    return created ? { pid, startToken: `win32:${created}` } : null;
  }

  /** One PowerShell call returns both numbers; `Get-Process` text is culture-invariant. */
  async readUsage(pid: number): Promise<ProcessUsage | null> {
    if (!Number.isInteger(pid) || pid <= 0) {
      return null;
    }
    // `pid` is a validated positive integer, so interpolating it into the command is safe.
    const script = `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($p) { "$($p.TotalProcessorTime.TotalSeconds) $($p.WorkingSet64)" }`;
    const result = await this.system.execFile(
      this.tools.powershell,
      ['-NoProfile', '-NonInteractive', '-Command', script],
      POWERSHELL_TIMEOUT_MS,
    );
    if (result.code !== 0) {
      const reason = result.stderr.trim() || `exit code ${result.code ?? 'none'}`;
      throw new Error(`Failed to read the resource use of process ${pid}: ${reason}`);
    }
    const [cpu, memory] = result.stdout.trim().split(' ').map(Number);
    return Number.isFinite(cpu) && Number.isFinite(memory)
      ? { cpuSeconds: cpu, memoryBytes: memory }
      : null;
  }

  /** Force-kills the process and all descendants; DayZ's graceful stop is RCON's job (DSM-00163). */
  async killTree(identity: ProcessIdentity): Promise<KillResult> {
    const refused = await this.verifyBeforeKill(identity);
    if (refused) {
      return refused;
    }

    const result = await this.system.execFile(
      this.tools.taskkill,
      ['/PID', String(identity.pid), '/T', '/F'],
      TASKKILL_TIMEOUT_MS,
    );
    if (result.code === TASKKILL_NOT_FOUND) {
      return 'not_running';
    }
    if (result.code !== 0) {
      throw new ProcessKillError(`taskkill failed for process ${identity.pid}.`, {
        pid: identity.pid,
        output: `${result.stdout}${result.stderr}`.trim(),
      });
    }
    if (await this.waitUntil(() => !this.isPidRunning(identity.pid), KILL_CONFIRM_TIMEOUT_MS)) {
      return 'killed';
    }
    throw new ProcessKillError(`Process ${identity.pid} is still running after taskkill.`, {
      pid: identity.pid,
    });
  }
}
