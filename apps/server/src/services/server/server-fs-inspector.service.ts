import fs from 'node:fs';

import {
  type DiscoveredMissionDto,
  SERVER_FS_CHECK_STATUS,
  SERVER_FS_ISSUE_SEVERITY,
  SERVER_FS_PATH_TARGET,
  type ServerFsCheckStatus,
  type ServerFsDiagnosticIssueDto,
  type ServerFsIssueCode,
  type ServerFsIssueSeverity,
  type ServerFsPathStatusDto,
  type ServerFsPathTarget,
  type ValidateServerPathsResponseDto,
  validateServerPathsResponseSchema,
} from '@aegis/api-contracts';
import { isValidMissionTemplate } from '@aegis/dayz-config';

import {
  getPlatformPathImpl,
  isDirectoryReadable,
  isHostAbsolutePath,
  isNonRelativeSubpath,
  isPathContainedWithin,
  normalizeRelativeSubpath,
  type PlatformPathImpl,
  probeDirectoryWritable,
  safeRealpath,
  safeStat,
  validateLexicalCandidate,
} from './server-path-safety';

interface InspectionContext {
  platform: NodeJS.Platform;
  pathImpl: PlatformPathImpl;
  issues: ServerFsDiagnosticIssueDto[];
}

export interface InspectServerPathsInput {
  serverId: string;
  platform: NodeJS.Platform;
  installPath: string;
  profilePath: string;
  missionPath?: string | null;
}

export function findFirstValidMissionTemplate(
  installReal: string,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const pathImpl = getPlatformPathImpl(platform);
  const mpmissionsReal = safeRealpath(pathImpl.join(installReal, 'mpmissions'));
  if (!mpmissionsReal || !isPathContainedWithin(mpmissionsReal, installReal, platform, false)) {
    return null;
  }

  const discovered = discoverMissions(installReal, {
    platform,
    pathImpl,
    issues: [],
  });
  const firstValid = discovered.find(
    mission => mission.hasInitScript && isValidMissionTemplate(mission.name),
  );
  return firstValid ? firstValid.name : null;
}

function inspectLexicalPath(
  target: ServerFsPathTarget,
  rawPath: string,
  ctx: InspectionContext,
):
  | { valid: true; configuredPath: string; trimmed: string }
  | { valid: false; configuredPath: string } {
  const isString = typeof rawPath === 'string';
  const configuredPath = isString ? rawPath : '';
  const lexical = validateLexicalCandidate(rawPath, ctx.platform);
  if (!lexical.valid) {
    ctx.issues.push({
      target,
      severity: SERVER_FS_ISSUE_SEVERITY.ERROR,
      code: lexical.code,
      message: lexical.message,
      path: isString ? rawPath : null,
    });
    return { valid: false, configuredPath };
  }
  return { valid: true, configuredPath, trimmed: lexical.trimmed };
}

export function serverExecutableName(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'DayZServer_x64.exe' : 'DayZServer';
}

function compareMissionNames(a: DiscoveredMissionDto, b: DiscoveredMissionDto): number {
  return (
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
    a.name.localeCompare(b.name, 'en')
  );
}

type PathProblem = {
  code: ServerFsIssueCode;
  message: string;
  path: string | null;
  severity?: ServerFsIssueSeverity;
};

/** Records one issue and returns the matching failed status (error, or warning for a warning issue). */
export function reportPath(
  ctx: InspectionContext,
  base: { target: ServerFsPathTarget; configuredPath: string; resolvedPath?: string | null },
  problem: PathProblem,
  fields: Partial<ServerFsPathStatusDto> = {},
): ServerFsPathStatusDto {
  const severity = problem.severity ?? SERVER_FS_ISSUE_SEVERITY.ERROR;
  ctx.issues.push({
    target: base.target,
    severity,
    code: problem.code,
    message: problem.message,
    path: problem.path,
  });
  return {
    target: base.target,
    configuredPath: base.configuredPath,
    resolvedPath: base.resolvedPath ?? null,
    status:
      severity === SERVER_FS_ISSUE_SEVERITY.WARNING
        ? SERVER_FS_CHECK_STATUS.WARNING
        : SERVER_FS_CHECK_STATUS.ERROR,
    exists: false,
    ...fields,
  };
}

export function reportExecutable(
  ctx: InspectionContext,
  problem: PathProblem,
  executablePath: string,
  present: boolean,
): { executablePath: string; executablePresent: boolean; executableRunnable: boolean } {
  ctx.issues.push({
    target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
    severity: problem.severity ?? SERVER_FS_ISSUE_SEVERITY.ERROR,
    code: problem.code,
    message: problem.message,
    path: problem.path,
  });
  return { executablePath, executablePresent: present, executableRunnable: false };
}

function inspectExecutable(
  resolvedInstall: string,
  ctx: InspectionContext,
): { executablePath: string; executablePresent: boolean; executableRunnable: boolean } {
  const expectedExeName = serverExecutableName(ctx.platform);
  const executablePath = ctx.pathImpl.join(resolvedInstall, expectedExeName);
  const exeStat = safeStat(executablePath);

  if (!exeStat.exists) {
    return reportExecutable(
      ctx,
      {
        code: 'EXECUTABLE_MISSING',
        message: `Required DayZ server executable '${expectedExeName}' was not found in '${resolvedInstall}'.`,
        path: executablePath,
      },
      executablePath,
      false,
    );
  }

  if (!exeStat.stat.isFile()) {
    return reportExecutable(
      ctx,
      {
        code: 'EXECUTABLE_NOT_FILE',
        message: `Expected executable '${expectedExeName}' at '${executablePath}' is not a regular file.`,
        path: executablePath,
      },
      executablePath,
      false,
    );
  }

  if (ctx.platform !== 'win32') {
    try {
      fs.accessSync(executablePath, fs.constants.X_OK);
    } catch {
      return reportExecutable(
        ctx,
        {
          code: 'EXECUTABLE_NOT_EXECUTABLE',
          message: `DayZ server binary '${expectedExeName}' lacks execute permissions (X_OK).`,
          path: executablePath,
        },
        executablePath,
        true,
      );
    }
  }

  return { executablePath, executablePresent: true, executableRunnable: true };
}

function inspectInstallPath(
  rawInstallPath: string,
  ctx: InspectionContext,
): { status: ServerFsPathStatusDto; resolvedInstall: string | null } {
  const lexical = inspectLexicalPath(SERVER_FS_PATH_TARGET.INSTALL_PATH, rawInstallPath, ctx);
  if (!lexical.valid) {
    return {
      status: {
        target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
        configuredPath: lexical.configuredPath,
        resolvedPath: null,
        status: SERVER_FS_CHECK_STATUS.ERROR,
        exists: false,
        isDirectory: null,
        executablePath: null,
        executablePresent: false,
        executableRunnable: false,
      },
      resolvedInstall: null,
    };
  }

  const base = {
    target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
    configuredPath: rawInstallPath,
  };

  if (!isHostAbsolutePath(lexical.trimmed, ctx.platform)) {
    return {
      status: reportPath(
        ctx,
        base,
        {
          code: 'INSTALL_PATH_NOT_ABSOLUTE',
          message: 'Installation path must be an absolute filesystem path.',
          path: lexical.trimmed,
        },
        {
          isDirectory: null,
          executablePath: null,
          executablePresent: false,
          executableRunnable: false,
        },
      ),
      resolvedInstall: null,
    };
  }

  const candidateInstall = ctx.pathImpl.resolve(lexical.trimmed);
  const expectedExeName = serverExecutableName(ctx.platform);
  const installStat = safeStat(candidateInstall);
  const noExecutable = (dir: string) => ({
    executablePath: ctx.pathImpl.join(dir, expectedExeName),
    executablePresent: false,
    executableRunnable: false,
  });

  if (!installStat.exists) {
    const isPermissionError =
      installStat.errorCode === 'EACCES' || installStat.errorCode === 'EPERM';
    return {
      status: reportPath(
        ctx,
        { ...base, resolvedPath: candidateInstall },
        {
          code: isPermissionError ? 'INSTALL_DIR_NOT_READABLE' : 'INSTALL_DIR_MISSING',
          message: isPermissionError
            ? `Permission denied inspecting installation directory '${candidateInstall}'.`
            : `Installation directory '${candidateInstall}' does not exist.`,
          path: candidateInstall,
        },
        { isDirectory: false, ...noExecutable(candidateInstall) },
      ),
      resolvedInstall: null,
    };
  }

  if (!installStat.stat.isDirectory()) {
    return {
      status: reportPath(
        ctx,
        { ...base, resolvedPath: candidateInstall },
        {
          code: 'INSTALL_PATH_NOT_DIRECTORY',
          message: `Installation path '${candidateInstall}' exists but is not a directory.`,
          path: candidateInstall,
        },
        { exists: true, isDirectory: false, ...noExecutable(candidateInstall) },
      ),
      resolvedInstall: null,
    };
  }

  const resolvedInstall = safeRealpath(candidateInstall) ?? candidateInstall;
  if (!isDirectoryReadable(resolvedInstall, ctx.platform)) {
    return {
      status: reportPath(
        ctx,
        { ...base, resolvedPath: resolvedInstall },
        {
          code: 'INSTALL_DIR_NOT_READABLE',
          message: `Installation directory '${resolvedInstall}' lacks read or traverse permissions.`,
          path: resolvedInstall,
        },
        { exists: true, isDirectory: true, ...noExecutable(resolvedInstall) },
      ),
      resolvedInstall: null,
    };
  }

  const exeCheck = inspectExecutable(resolvedInstall, ctx);
  const installValid = exeCheck.executablePresent && exeCheck.executableRunnable;

  return {
    status: {
      target: SERVER_FS_PATH_TARGET.INSTALL_PATH,
      configuredPath: rawInstallPath,
      resolvedPath: resolvedInstall,
      status: installValid ? SERVER_FS_CHECK_STATUS.VALID : SERVER_FS_CHECK_STATUS.ERROR,
      exists: true,
      isDirectory: true,
      ...exeCheck,
    },
    resolvedInstall,
  };
}

function inspectDiscoveredMissionEntry(
  entry: fs.Dirent,
  mpmissionsReal: string,
  ctx: InspectionContext,
): DiscoveredMissionDto | null {
  if (entry.name.startsWith('.')) {
    return null;
  }
  if (!entry.isDirectory() && !entry.isSymbolicLink()) {
    return null;
  }

  const childCandidate = ctx.pathImpl.join(mpmissionsReal, entry.name);
  const childReal = safeRealpath(childCandidate);
  if (!childReal || !isPathContainedWithin(childReal, mpmissionsReal, ctx.platform, false)) {
    return null;
  }

  const childStat = safeStat(childReal);
  if (!childStat.exists || !childStat.stat.isDirectory()) {
    return null;
  }
  if (!isDirectoryReadable(childReal, ctx.platform)) {
    return null;
  }

  const initStat = safeStat(ctx.pathImpl.join(childReal, 'init.c'));
  const dbStat = safeStat(ctx.pathImpl.join(childReal, 'db'));

  return {
    name: entry.name,
    relativePath: `mpmissions/${entry.name}`,
    resolvedPath: childReal,
    hasInitScript: initStat.exists && initStat.stat.isFile(),
    hasEconomyDb: dbStat.exists && dbStat.stat.isDirectory(),
  };
}

function discoverMissions(
  resolvedInstall: string | null,
  ctx: InspectionContext,
): DiscoveredMissionDto[] {
  if (!resolvedInstall) {
    return [];
  }

  const mpmissionsCandidate = ctx.pathImpl.join(resolvedInstall, 'mpmissions');
  const mpmissionsStat = safeStat(mpmissionsCandidate);

  if (!mpmissionsStat.exists) {
    ctx.issues.push({
      target: SERVER_FS_PATH_TARGET.MISSION_PATH,
      severity: SERVER_FS_ISSUE_SEVERITY.WARNING,
      code: 'MPMISSIONS_DIR_MISSING',
      message: `No 'mpmissions' directory was found under '${resolvedInstall}'.`,
      path: mpmissionsCandidate,
    });
    return [];
  }

  if (!mpmissionsStat.stat.isDirectory()) {
    ctx.issues.push({
      target: SERVER_FS_PATH_TARGET.MISSION_PATH,
      severity: SERVER_FS_ISSUE_SEVERITY.WARNING,
      code: 'MPMISSIONS_PATH_NOT_DIRECTORY',
      message: `Expected 'mpmissions' at '${mpmissionsCandidate}' is not a directory.`,
      path: mpmissionsCandidate,
    });
    return [];
  }

  const mpmissionsReal = safeRealpath(mpmissionsCandidate);
  if (!mpmissionsReal) {
    ctx.issues.push({
      target: SERVER_FS_PATH_TARGET.MISSION_PATH,
      severity: SERVER_FS_ISSUE_SEVERITY.WARNING,
      code: 'MPMISSIONS_DIR_MISSING',
      message: `Unable to resolve 'mpmissions' directory at '${mpmissionsCandidate}'.`,
      path: mpmissionsCandidate,
    });
    return [];
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(mpmissionsReal, { withFileTypes: true });
  } catch {
    ctx.issues.push({
      target: SERVER_FS_PATH_TARGET.MISSION_PATH,
      severity: SERVER_FS_ISSUE_SEVERITY.WARNING,
      code: 'MPMISSIONS_DIR_MISSING',
      message: `Unable to read 'mpmissions' directory at '${mpmissionsReal}'.`,
      path: mpmissionsReal,
    });
    return [];
  }

  const discovered: DiscoveredMissionDto[] = [];
  for (const entry of entries) {
    const mission = inspectDiscoveredMissionEntry(entry, mpmissionsReal, ctx);
    if (mission) {
      discovered.push(mission);
    }
  }

  return discovered.sort(compareMissionNames);
}

function inspectBattleyeDirectory(
  resolvedProfile: string,
  ctx: InspectionContext,
): ServerFsPathStatusDto {
  const candidateBattleye = ctx.pathImpl.join(resolvedProfile, 'BattlEye');
  const beStat = safeStat(candidateBattleye);

  const base = {
    target: SERVER_FS_PATH_TARGET.BATTLEYE_PATH,
    configuredPath: candidateBattleye,
    resolvedPath: candidateBattleye,
  };

  if (!beStat.exists) {
    return reportPath(
      ctx,
      base,
      {
        code: 'BATTLEYE_DIR_MISSING',
        message: `BattlEye directory '${candidateBattleye}' does not exist yet.`,
        path: candidateBattleye,
        severity: SERVER_FS_ISSUE_SEVERITY.WARNING,
      },
      { isDirectory: false, writable: false },
    );
  }

  if (!beStat.stat.isDirectory()) {
    return reportPath(
      ctx,
      base,
      {
        code: 'BATTLEYE_PATH_NOT_DIRECTORY',
        message: `BattlEye path '${candidateBattleye}' exists but is not a directory.`,
        path: candidateBattleye,
      },
      { exists: true, isDirectory: false, writable: false },
    );
  }

  const resolvedBattleye = safeRealpath(candidateBattleye) ?? candidateBattleye;
  const writable = probeDirectoryWritable(resolvedBattleye, ctx.pathImpl);
  if (!writable) {
    ctx.issues.push({
      target: SERVER_FS_PATH_TARGET.BATTLEYE_PATH,
      severity: SERVER_FS_ISSUE_SEVERITY.ERROR,
      code: 'BATTLEYE_DIR_NOT_WRITABLE',
      message: `BattlEye directory '${resolvedBattleye}' is not writable by the Aegis service.`,
      path: resolvedBattleye,
    });
  }

  return {
    target: SERVER_FS_PATH_TARGET.BATTLEYE_PATH,
    configuredPath: candidateBattleye,
    resolvedPath: resolvedBattleye,
    status: writable ? SERVER_FS_CHECK_STATUS.VALID : SERVER_FS_CHECK_STATUS.ERROR,
    exists: true,
    isDirectory: true,
    writable,
  };
}

function buildSkippedBattleyeStatus(
  baseProfilePath: string,
  pathImpl: PlatformPathImpl,
): ServerFsPathStatusDto {
  return {
    target: SERVER_FS_PATH_TARGET.BATTLEYE_PATH,
    configuredPath: pathImpl.join(baseProfilePath, 'BattlEye'),
    resolvedPath: null,
    status: SERVER_FS_CHECK_STATUS.SKIPPED,
    exists: false,
    isDirectory: null,
    writable: null,
  };
}

function inspectProfileAndBattlEye(
  rawProfilePath: string,
  resolvedInstall: string | null,
  ctx: InspectionContext,
): { profileStatus: ServerFsPathStatusDto; battleyeStatus: ServerFsPathStatusDto } {
  const lexical = inspectLexicalPath(SERVER_FS_PATH_TARGET.PROFILE_PATH, rawProfilePath, ctx);
  if (!lexical.valid) {
    return {
      profileStatus: {
        target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
        configuredPath: lexical.configuredPath,
        resolvedPath: null,
        status: SERVER_FS_CHECK_STATUS.ERROR,
        exists: false,
        isDirectory: null,
        writable: null,
      },
      battleyeStatus: buildSkippedBattleyeStatus(lexical.configuredPath.trim(), ctx.pathImpl),
    };
  }

  if (isNonRelativeSubpath(lexical.trimmed, ctx.platform)) {
    return {
      profileStatus: reportPath(
        ctx,
        { target: SERVER_FS_PATH_TARGET.PROFILE_PATH, configuredPath: lexical.trimmed },
        {
          code: 'PROFILE_PATH_NOT_RELATIVE',
          message: 'Profile path must be relative to the installation path (e.g. profiles).',
          path: lexical.trimmed,
        },
        { isDirectory: null, writable: null },
      ),
      battleyeStatus: buildSkippedBattleyeStatus(lexical.trimmed, ctx.pathImpl),
    };
  }

  if (!resolvedInstall) {
    return {
      profileStatus: {
        target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
        configuredPath: rawProfilePath,
        resolvedPath: null,
        status: SERVER_FS_CHECK_STATUS.SKIPPED,
        exists: false,
        isDirectory: null,
        writable: null,
      },
      battleyeStatus: buildSkippedBattleyeStatus(lexical.trimmed, ctx.pathImpl),
    };
  }

  const candidateProfile = ctx.pathImpl.resolve(
    resolvedInstall,
    normalizeRelativeSubpath(lexical.trimmed, ctx.pathImpl),
  );
  const profileStat = safeStat(candidateProfile);

  const base = { target: SERVER_FS_PATH_TARGET.PROFILE_PATH, configuredPath: rawProfilePath };
  const skippedBattleye = buildSkippedBattleyeStatus(candidateProfile, ctx.pathImpl);

  if (!profileStat.exists) {
    return {
      profileStatus: reportPath(
        ctx,
        { ...base, resolvedPath: candidateProfile },
        {
          code: 'PROFILE_DIR_MISSING',
          message: `Profile directory '${candidateProfile}' does not exist.`,
          path: candidateProfile,
        },
        { isDirectory: false, writable: false },
      ),
      battleyeStatus: skippedBattleye,
    };
  }

  const installReal = safeRealpath(resolvedInstall) ?? resolvedInstall;
  const profileReal = safeRealpath(candidateProfile) ?? candidateProfile;
  if (!isPathContainedWithin(profileReal, installReal, ctx.platform, false)) {
    return {
      profileStatus: reportPath(
        ctx,
        { ...base, resolvedPath: profileReal },
        {
          code: 'PROFILE_SYMLINK_ESCAPE',
          message: 'Profile directory resolves outside the installation directory.',
          path: profileReal,
        },
        { exists: true, isDirectory: profileStat.stat.isDirectory(), writable: null },
      ),
      battleyeStatus: skippedBattleye,
    };
  }

  if (!profileStat.stat.isDirectory()) {
    return {
      profileStatus: reportPath(
        ctx,
        { ...base, resolvedPath: candidateProfile },
        {
          code: 'PROFILE_PATH_NOT_DIRECTORY',
          message: `Profile path '${candidateProfile}' exists but is not a directory.`,
          path: candidateProfile,
        },
        { exists: true, isDirectory: false, writable: false },
      ),
      battleyeStatus: skippedBattleye,
    };
  }

  const writable = probeDirectoryWritable(profileReal, ctx.pathImpl);
  if (!writable) {
    ctx.issues.push({
      target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
      severity: SERVER_FS_ISSUE_SEVERITY.ERROR,
      code: 'PROFILE_DIR_NOT_WRITABLE',
      message: `Profile directory '${profileReal}' is not writable by the Aegis service.`,
      path: profileReal,
    });
  }

  return {
    profileStatus: {
      target: SERVER_FS_PATH_TARGET.PROFILE_PATH,
      configuredPath: rawProfilePath,
      resolvedPath: profileReal,
      status: writable ? SERVER_FS_CHECK_STATUS.VALID : SERVER_FS_CHECK_STATUS.ERROR,
      exists: true,
      isDirectory: true,
      writable,
    },
    battleyeStatus: inspectBattleyeDirectory(profileReal, ctx),
  };
}

function resolveMissionCandidate(
  trimmed: string,
  resolvedInstall: string | null,
  ctx: InspectionContext,
): { candidateMission: string; containmentBase: string } | null {
  if (!resolvedInstall) {
    return null;
  }
  if (!/[\\/]/.test(trimmed)) {
    return {
      candidateMission: ctx.pathImpl.resolve(resolvedInstall, 'mpmissions', trimmed),
      containmentBase: ctx.pathImpl.join(resolvedInstall, 'mpmissions'),
    };
  }
  return {
    candidateMission: ctx.pathImpl.resolve(
      resolvedInstall,
      normalizeRelativeSubpath(trimmed, ctx.pathImpl),
    ),
    containmentBase: resolvedInstall,
  };
}

function inspectMissionArtifacts(
  resolvedMission: string,
  rawMissionPath: string,
  ctx: InspectionContext,
): ServerFsPathStatusDto {
  if (!isDirectoryReadable(resolvedMission, ctx.platform)) {
    return reportPath(
      ctx,
      {
        target: SERVER_FS_PATH_TARGET.MISSION_PATH,
        configuredPath: rawMissionPath,
        resolvedPath: resolvedMission,
      },
      {
        code: 'MISSION_DIR_MISSING',
        message: `Mission directory '${resolvedMission}' lacks read or traverse permissions.`,
        path: resolvedMission,
      },
      { exists: true, isDirectory: true, hasInitScript: null, hasEconomyDb: null },
    );
  }

  const initStat = safeStat(ctx.pathImpl.join(resolvedMission, 'init.c'));
  const hasInitScript = initStat.exists && initStat.stat.isFile();
  const dbStat = safeStat(ctx.pathImpl.join(resolvedMission, 'db'));
  const hasEconomyDb = dbStat.exists && dbStat.stat.isDirectory();

  if (!hasInitScript) {
    ctx.issues.push({
      target: SERVER_FS_PATH_TARGET.MISSION_PATH,
      severity: SERVER_FS_ISSUE_SEVERITY.ERROR,
      code: 'MISSION_INIT_SCRIPT_MISSING',
      message: `Mission directory '${resolvedMission}' is missing required 'init.c' entry script.`,
      path: resolvedMission,
    });
  }

  if (!hasEconomyDb) {
    ctx.issues.push({
      target: SERVER_FS_PATH_TARGET.MISSION_PATH,
      severity: SERVER_FS_ISSUE_SEVERITY.WARNING,
      code: 'MISSION_ECONOMY_DB_MISSING',
      message: `Mission directory '${resolvedMission}' does not contain a 'db/' Central Economy directory.`,
      path: resolvedMission,
    });
  }

  let status: ServerFsCheckStatus = SERVER_FS_CHECK_STATUS.VALID;
  if (!hasInitScript) {
    status = SERVER_FS_CHECK_STATUS.ERROR;
  } else if (!hasEconomyDb) {
    status = SERVER_FS_CHECK_STATUS.WARNING;
  }

  return {
    target: SERVER_FS_PATH_TARGET.MISSION_PATH,
    configuredPath: rawMissionPath,
    resolvedPath: resolvedMission,
    status,
    exists: true,
    isDirectory: true,
    hasInitScript,
    hasEconomyDb,
  };
}

function inspectMissionPath(
  rawMissionPath: string | null | undefined,
  resolvedInstall: string | null,
  ctx: InspectionContext,
): ServerFsPathStatusDto {
  if (rawMissionPath == null || rawMissionPath.trim().length === 0) {
    return {
      target: SERVER_FS_PATH_TARGET.MISSION_PATH,
      configuredPath: '',
      resolvedPath: null,
      status: SERVER_FS_CHECK_STATUS.SKIPPED,
      exists: false,
      isDirectory: null,
      hasInitScript: null,
      hasEconomyDb: null,
    };
  }

  const lexical = inspectLexicalPath(SERVER_FS_PATH_TARGET.MISSION_PATH, rawMissionPath, ctx);
  if (!lexical.valid) {
    return {
      target: SERVER_FS_PATH_TARGET.MISSION_PATH,
      configuredPath: lexical.configuredPath,
      resolvedPath: null,
      status: SERVER_FS_CHECK_STATUS.ERROR,
      exists: false,
      isDirectory: null,
      hasInitScript: null,
      hasEconomyDb: null,
    };
  }

  if (isNonRelativeSubpath(lexical.trimmed, ctx.platform)) {
    return reportPath(
      ctx,
      { target: SERVER_FS_PATH_TARGET.MISSION_PATH, configuredPath: lexical.trimmed },
      {
        code: 'MISSION_PATH_NOT_RELATIVE',
        message:
          'Mission path must be relative to the installation path (e.g. mpmissions\\dayzOffline.chernarusplus).',
        path: lexical.trimmed,
      },
      { isDirectory: null, hasInitScript: null, hasEconomyDb: null },
    );
  }

  const resolvedTarget = resolveMissionCandidate(lexical.trimmed, resolvedInstall, ctx);

  if (!resolvedTarget) {
    return {
      target: SERVER_FS_PATH_TARGET.MISSION_PATH,
      configuredPath: rawMissionPath,
      resolvedPath: null,
      status: SERVER_FS_CHECK_STATUS.SKIPPED,
      exists: false,
      isDirectory: null,
      hasInitScript: null,
      hasEconomyDb: null,
    };
  }

  const { candidateMission, containmentBase } = resolvedTarget;
  const missionStat = safeStat(candidateMission);
  const base = { target: SERVER_FS_PATH_TARGET.MISSION_PATH, configuredPath: rawMissionPath };
  if (!missionStat.exists) {
    return reportPath(
      ctx,
      { ...base, resolvedPath: candidateMission },
      {
        code: 'MISSION_DIR_MISSING',
        message: `Mission directory '${candidateMission}' does not exist.`,
        path: candidateMission,
      },
      { isDirectory: false, hasInitScript: false, hasEconomyDb: false },
    );
  }

  const baseReal = safeRealpath(containmentBase);
  const missionReal = safeRealpath(candidateMission);
  if (
    baseReal &&
    missionReal &&
    !isPathContainedWithin(missionReal, baseReal, ctx.platform, false)
  ) {
    return reportPath(
      ctx,
      { ...base, resolvedPath: missionReal },
      {
        code: 'MISSION_SYMLINK_ESCAPE',
        message: `Mission path '${lexical.trimmed}' resolves outside the permitted DayZ installation boundary.`,
        path: missionReal,
      },
      {
        exists: true,
        isDirectory: missionStat.stat.isDirectory(),
        hasInitScript: null,
        hasEconomyDb: null,
      },
    );
  }

  if (!missionStat.stat.isDirectory()) {
    return reportPath(
      ctx,
      { ...base, resolvedPath: candidateMission },
      {
        code: 'MISSION_PATH_NOT_DIRECTORY',
        message: `Mission path '${candidateMission}' exists but is not a directory.`,
        path: candidateMission,
      },
      { exists: true, isDirectory: false, hasInitScript: false, hasEconomyDb: false },
    );
  }

  const resolvedMission = safeRealpath(candidateMission) ?? candidateMission;
  return inspectMissionArtifacts(resolvedMission, rawMissionPath, ctx);
}

export class ServerFsInspectorService {
  public inspect(input: InspectServerPathsInput): ValidateServerPathsResponseDto {
    const { platform } = input;
    const ctx: InspectionContext = {
      platform,
      pathImpl: getPlatformPathImpl(platform),
      issues: [],
    };

    const installResult = inspectInstallPath(input.installPath, ctx);
    const discoveredMissions = discoverMissions(installResult.resolvedInstall, ctx);
    const { profileStatus, battleyeStatus } = inspectProfileAndBattlEye(
      input.profilePath,
      installResult.resolvedInstall,
      ctx,
    );
    const missionStatus = inspectMissionPath(input.missionPath, installResult.resolvedInstall, ctx);

    const hasBlockingError = ctx.issues.some(
      issue => issue.severity === SERVER_FS_ISSUE_SEVERITY.ERROR,
    );
    const valid =
      !hasBlockingError &&
      installResult.status.status === SERVER_FS_CHECK_STATUS.VALID &&
      profileStatus.status === SERVER_FS_CHECK_STATUS.VALID &&
      (missionStatus.status === SERVER_FS_CHECK_STATUS.VALID ||
        missionStatus.status === SERVER_FS_CHECK_STATUS.WARNING ||
        missionStatus.status === SERVER_FS_CHECK_STATUS.SKIPPED);

    return validateServerPathsResponseSchema.parse({
      serverId: input.serverId,
      valid,
      platform,
      checkedAt: new Date().toISOString(),
      writesProbeFile: true,
      paths: {
        installPath: installResult.status,
        profilePath: profileStatus,
        battleyePath: battleyeStatus,
        missionPath: missionStatus,
      },
      discoveredMissions,
      issues: ctx.issues,
    });
  }
}

export const serverFsInspectorService = new ServerFsInspectorService();
