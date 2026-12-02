import path from 'node:path';
import { describe, expect, it } from 'vitest';

import type { ServerFsDiagnosticIssueDto } from '@aegis/api-contracts';

import { reportExecutable, reportPath } from './server-fs-inspector.service';

// R-FS-1: the status builder. Assumes `reportPath` and `reportExecutable` are exported from the service module.
const buildContext = () => ({
  platform: 'linux' as const,
  pathImpl: path.posix,
  issues: [] as ServerFsDiagnosticIssueDto[],
});

describe('reportPath (R-FS-1)', () => {
  const base = { target: 'profilePath' as const, configuredPath: 'profiles' };
  const problem = {
    code: 'PROFILE_DIR_MISSING' as const,
    message: 'Profile directory is missing.',
    path: '/srv/dz/profiles',
  };

  it('records the issue with the base target and the default error severity', () => {
    const ctx = buildContext();

    reportPath(ctx, base, problem);

    expect(ctx.issues).toEqual([
      {
        target: 'profilePath',
        severity: 'error',
        code: 'PROFILE_DIR_MISSING',
        message: 'Profile directory is missing.',
        path: '/srv/dz/profiles',
      },
    ]);
  });

  it('returns an error status that does not exist and has no resolved path by default', () => {
    const status = reportPath(buildContext(), base, problem);

    expect(status).toEqual({
      target: 'profilePath',
      configuredPath: 'profiles',
      resolvedPath: null,
      status: 'error',
      exists: false,
    });
  });

  it('returns a warning status for a warning issue and keeps the warning severity', () => {
    const ctx = buildContext();

    const status = reportPath(ctx, base, { ...problem, severity: 'warning' });

    expect(status.status).toBe('warning');
    expect(ctx.issues[0]?.severity).toBe('warning');
  });

  it('takes resolvedPath from the base', () => {
    const status = reportPath(
      buildContext(),
      { ...base, resolvedPath: '/srv/dz/profiles' },
      problem,
    );

    expect(status.resolvedPath).toBe('/srv/dz/profiles');
  });

  it('lets fields override exists and add target-specific flags', () => {
    const status = reportPath(buildContext(), base, problem, {
      exists: true,
      isDirectory: false,
      writable: false,
    });

    expect(status).toMatchObject({ exists: true, isDirectory: false, writable: false });
  });

  it('keeps a null issue path', () => {
    const ctx = buildContext();

    reportPath(ctx, base, { ...problem, path: null });

    expect(ctx.issues[0]?.path).toBeNull();
  });

  it('appends to existing issues without touching them', () => {
    const ctx = buildContext();

    reportPath(ctx, base, problem);
    reportPath(
      ctx,
      { ...base, target: 'battleyePath' },
      { ...problem, code: 'BATTLEYE_DIR_MISSING' },
    );

    expect(ctx.issues.map(issue => issue.code)).toEqual([
      'PROFILE_DIR_MISSING',
      'BATTLEYE_DIR_MISSING',
    ]);
  });
});

describe('reportExecutable (R-FS-1)', () => {
  const problem = {
    code: 'EXECUTABLE_MISSING' as const,
    message: 'Executable missing.',
    path: '/srv/dz/DayZServer',
  };

  it('records an install-path error issue', () => {
    const ctx = buildContext();

    reportExecutable(ctx, problem, '/srv/dz/DayZServer', false);

    expect(ctx.issues).toEqual([
      {
        target: 'installPath',
        severity: 'error',
        code: 'EXECUTABLE_MISSING',
        message: 'Executable missing.',
        path: '/srv/dz/DayZServer',
      },
    ]);
  });

  it('returns not runnable and reports the given presence', () => {
    expect(reportExecutable(buildContext(), problem, '/srv/dz/DayZServer', false)).toEqual({
      executablePath: '/srv/dz/DayZServer',
      executablePresent: false,
      executableRunnable: false,
    });
    expect(reportExecutable(buildContext(), problem, '/srv/dz/DayZServer', true)).toEqual({
      executablePath: '/srv/dz/DayZServer',
      executablePresent: true,
      executableRunnable: false,
    });
  });
});
