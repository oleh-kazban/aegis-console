import {
  LAUNCH_CPU_COUNT_RANGE,
  LAUNCH_FPS_RANGE,
  type LaunchOptionsDto,
} from '@aegis/api-contracts';
import { i18n } from '@aegis/web/core/i18n';

export type LaunchBooleanOption = Exclude<keyof LaunchOptionsDto, 'cpuCount' | 'limitFPS'>;

/** Form state: numeric options stay strings while typing; `''` means "engine default". */
export interface LaunchOptionsFormState extends Record<string, unknown> {
  cpuCount: string;
  limitFPS: string;
  doLogs: boolean;
  adminLog: boolean;
  netLog: boolean;
  freezeCheck: boolean;
  scriptDebug: boolean;
  filePatching: boolean;
}

export const LAUNCH_OPTION_FIELD_ERROR_KEYS = {
  cpuCount: 'launchOptions.cpuCount',
  limitFPS: 'launchOptions.limitFPS',
} as const;

/** Label and description live in the dictionary under `serverSettings.launch.options.<key>`. */
export interface LaunchBooleanOptionMeta {
  key: LaunchBooleanOption;
  flag: string;
}

export const LAUNCH_BOOLEAN_OPTIONS: readonly LaunchBooleanOptionMeta[] = [
  { key: 'doLogs', flag: '-doLogs' },
  { key: 'adminLog', flag: '-adminLog' },
  { key: 'netLog', flag: '-netLog' },
  { key: 'freezeCheck', flag: '-freezeCheck' },
  { key: 'scriptDebug', flag: '-scriptDebug=true' },
  { key: 'filePatching', flag: '-filePatching' },
];

export function toLaunchOptionsFormState(options: LaunchOptionsDto): LaunchOptionsFormState {
  return {
    cpuCount: options.cpuCount === null ? '' : String(options.cpuCount),
    limitFPS: options.limitFPS === null ? '' : String(options.limitFPS),
    doLogs: options.doLogs,
    adminLog: options.adminLog,
    netLog: options.netLog,
    freezeCheck: options.freezeCheck,
    scriptDebug: options.scriptDebug,
    filePatching: options.filePatching,
  };
}

function toOptionalNumber(value: string): number | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : Number(trimmed);
}

/** Converts form state to the API DTO. Invalid numbers pass through so validation reports them. */
export function toLaunchOptionsDto(state: LaunchOptionsFormState): LaunchOptionsDto {
  return {
    cpuCount: toOptionalNumber(state.cpuCount),
    limitFPS: toOptionalNumber(state.limitFPS),
    doLogs: state.doLogs,
    adminLog: state.adminLog,
    netLog: state.netLog,
    freezeCheck: state.freezeCheck,
    scriptDebug: state.scriptDebug,
    filePatching: state.filePatching,
  };
}

function validateRange(
  value: string,
  range: { min: number; max: number },
  messageKey: 'serverSettings.validation.cpuCountRange' | 'serverSettings.validation.fpsLimitRange',
): string | null {
  const parsed = toOptionalNumber(value);
  if (parsed === null) {
    return null;
  }
  if (!Number.isInteger(parsed) || parsed < range.min || parsed > range.max) {
    return i18n.t(messageKey, { min: range.min, max: range.max });
  }
  return null;
}

export function validateLaunchOptions(state: LaunchOptionsFormState): Record<string, string> {
  const errors: Record<string, string> = {};
  const cpuError = validateRange(
    state.cpuCount,
    LAUNCH_CPU_COUNT_RANGE,
    'serverSettings.validation.cpuCountRange',
  );
  if (cpuError) {
    errors[LAUNCH_OPTION_FIELD_ERROR_KEYS.cpuCount] = cpuError;
  }
  const fpsError = validateRange(
    state.limitFPS,
    LAUNCH_FPS_RANGE,
    'serverSettings.validation.fpsLimitRange',
  );
  if (fpsError) {
    errors[LAUNCH_OPTION_FIELD_ERROR_KEYS.limitFPS] = fpsError;
  }
  return errors;
}
