import { initReactI18next } from 'react-i18next';

import i18n from 'i18next';

import { ApiError, isConnectionProblem, ValidationError } from '@aegis/api-client';
import {
  type ApiErrorCode,
  type ApiErrorParams,
  type ApiFieldErrorsMap,
  CONFIG_PATH_INVALID_REASONS,
  type ServerFsDiagnosticIssueDto,
} from '@aegis/api-contracts';
import type { ModuleErrorCode, ModuleNotificationCode } from '@aegis/module-api';

// Types only: the module list imports this file, so it must not import the list.
import type { ModuleDictionaries } from '../modules/module-web';

import {
  enUSTranslations,
  type NotificationCode,
  type ToastTranslationEntry,
} from './locales/en-US';
import { ukUATranslations } from './locales/uk-UA';
import { initialLanguage } from './language';

export const SERVER_MESSAGE_PREFERRED_CODES: readonly ApiErrorCode[] = [
  'STORAGE_PATH_INVALID',
  'STORAGE_PATH_NOT_WRITABLE',
  'INVALID_STEAMCMD_PATH',
  'INSUFFICIENT_STORAGE_SPACE',
];

export const resources = {
  'en-US': {
    translation: enUSTranslations,
  },
  'uk-UA': {
    translation: ukUATranslations,
  },
} as const;

if (!i18n.isInitialized) {
  const lng = initialLanguage();
  document.documentElement.lang = lng;
  void i18n.use(initReactI18next).init({
    resources,
    lng,
    fallbackLng: 'en-US',
    interpolation: {
      escapeValue: false,
    },
  });
}

/** Module codes and the namespace (module id) that holds their text. */
const moduleNamespaces = {
  errors: new Map<string, string>(),
  notifications: new Map<string, string>(),
};

/** Adds a module's dictionaries under the namespace of its id. */
export function registerModuleMessages(moduleId: string, dictionaries: ModuleDictionaries): void {
  const en = dictionaries['en-US'] as Partial<Record<'errors' | 'notifications', object>>;
  const added = (['errors', 'notifications'] as const).flatMap(kind =>
    Object.keys(en[kind] ?? {}).map(code => ({ kind, code })),
  );
  // Every code is checked before anything is added.
  for (const { kind, code } of added) {
    const owner = moduleNamespaces[kind].get(code);
    if (Object.hasOwn(enUSTranslations[kind], code) || (owner && owner !== moduleId)) {
      throw new Error(`Module "${moduleId}" cannot take the code "${code}": it is already used.`);
    }
  }
  for (const { kind, code } of added) moduleNamespaces[kind].set(code, moduleId);
  for (const language of ['en-US', 'uk-UA'] as const) {
    i18n.addResourceBundle(language, moduleId, dictionaries[language], true, true);
  }
}

/** Module keys are not in the typed catalogue of core, and differ from build to build. */
function moduleText(
  namespace: string,
  path: string,
  params: ApiErrorParams,
): ToastTranslationEntry {
  const translate = i18n.t.bind(i18n) as unknown as (key: string, options: object) => string;
  return {
    title: translate(`${path}.title`, { ...params, ns: namespace }),
    description: translate(`${path}.description`, { ...params, ns: namespace }),
  };
}

function isKnownErrorCode(code: unknown): code is ApiErrorCode | ModuleErrorCode {
  return (
    typeof code === 'string' &&
    (code in enUSTranslations.errors || moduleNamespaces.errors.has(code))
  );
}

/** Codes whose text is plural: the param that holds the count, passed to i18next as `count`. */
const COUNT_PARAM: Partial<Record<string, string>> = {
  CONFIG_VALIDATION_FAILED: 'errorCount',
  MODS_BATCH_ADDED: 'addedCount',
} satisfies Partial<Record<ApiErrorCode | NotificationCode, string>>;

function withCount(code: string, params?: ApiErrorParams): ApiErrorParams {
  const countParam = COUNT_PARAM[code];
  const safeParams = params ?? {};
  return countParam && countParam in safeParams
    ? { ...safeParams, count: safeParams[countParam] }
    : safeParams;
}

function translateErrorCode(
  errorCode: ApiErrorCode | ModuleErrorCode,
  params?: ApiErrorParams,
): ToastTranslationEntry {
  const namespace = moduleNamespaces.errors.get(errorCode);
  if (namespace) return moduleText(namespace, `errors.${errorCode}`, params ?? {});
  const code = errorCode as ApiErrorCode;
  const safeParams = withCount(code, params);
  const reason =
    code === 'CONFIG_PATH_INVALID'
      ? CONFIG_PATH_INVALID_REASONS.find(known => known === safeParams.reason)
      : undefined;
  return {
    title: i18n.t(`errors.${code}.title`, safeParams),
    description: reason
      ? i18n.t(`configPathReasons.${reason}`, safeParams)
      : i18n.t(`errors.${code}.description`, safeParams),
  };
}

function clientError(
  code: 'REQUEST_TIMED_OUT' | 'CONNECTION_LOST' | 'UNEXPECTED_RESPONSE',
): ToastTranslationEntry {
  return {
    title: i18n.t(`clientErrors.${code}.title`),
    description: i18n.t(`clientErrors.${code}.description`),
  };
}

function extractErrorDetails(error: unknown): {
  errorCode?: ApiErrorCode | ModuleErrorCode;
  params?: ApiErrorParams;
  apiMessage?: string;
} {
  if (typeof ApiError === 'function' && error instanceof ApiError) {
    return {
      errorCode: isKnownErrorCode(error.errorCode) ? error.errorCode : undefined,
      params: error.params,
      apiMessage: error.apiMessage,
    };
  }

  if (error && typeof error === 'object') {
    const raw = error as {
      errorCode?: unknown;
      params?: ApiErrorParams;
      apiMessage?: unknown;
    };
    return {
      errorCode: isKnownErrorCode(raw.errorCode) ? raw.errorCode : undefined,
      params: raw.params,
      apiMessage:
        typeof raw.apiMessage === 'string' && raw.apiMessage.length > 0
          ? raw.apiMessage
          : undefined,
    };
  }

  return {};
}

export function resolveApiErrorMessage(
  error: unknown,
  fallbackTitleArg?: string,
  fallbackDescriptionArg?: string,
): ToastTranslationEntry {
  const { errorCode, params, apiMessage } = extractErrorDetails(error);
  const fallbackTitle = fallbackTitleArg ?? i18n.t('shell.errors.operationFailed');
  const fallbackDescription = fallbackDescriptionArg ?? i18n.t('shell.errors.unexpected');

  if (error instanceof ApiError && error.mayHaveSucceeded) {
    return clientError('REQUEST_TIMED_OUT');
  }

  if (isConnectionProblem(error)) {
    return clientError('CONNECTION_LOST');
  }

  if (
    (error instanceof ApiError && error.kind === 'unexpected-response') ||
    error instanceof ValidationError
  ) {
    return clientError('UNEXPECTED_RESPONSE');
  }

  if (errorCode) {
    const translated = translateErrorCode(errorCode, params);
    return apiMessage && (SERVER_MESSAGE_PREFERRED_CODES as readonly string[]).includes(errorCode)
      ? { title: translated.title, description: apiMessage }
      : translated;
  }

  if (apiMessage) {
    return {
      title: fallbackTitle,
      description: apiMessage,
    };
  }

  if (error instanceof ApiError) {
    return { title: fallbackTitle, description: fallbackDescription };
  }

  if (error instanceof Error && error.message) {
    return {
      title: fallbackTitle,
      description: error.message,
    };
  }

  return {
    title: fallbackTitle,
    description: fallbackDescription,
  };
}

export function extractApiFieldErrors(error: unknown): ApiFieldErrorsMap | undefined {
  if (typeof ApiError === 'function' && error instanceof ApiError) {
    return error.fieldErrors;
  }

  if (error && typeof error === 'object' && 'fieldErrors' in error) {
    const raw = (error as { fieldErrors?: unknown }).fieldErrors;
    if (raw && typeof raw === 'object') {
      return raw as ApiFieldErrorsMap;
    }
  }

  return undefined;
}

export function resolveFieldErrors(fieldErrors?: ApiFieldErrorsMap): Record<string, string> {
  if (!fieldErrors) {
    return {};
  }

  const resolved: Record<string, string> = {};
  for (const [field, issue] of Object.entries(fieldErrors)) {
    if (issue.code in enUSTranslations.validation) {
      resolved[field] = i18n.t(`validation.${issue.code}`, {
        ...issue.params,
        message: issue.message,
      });
    } else {
      resolved[field] = issue.message;
    }
  }

  return resolved;
}

export function resolveNotificationMessage(
  notificationCode: NotificationCode | ModuleNotificationCode,
  params?: ApiErrorParams,
): ToastTranslationEntry {
  const namespace = moduleNamespaces.notifications.get(notificationCode);
  if (namespace) {
    return moduleText(namespace, `notifications.${notificationCode}`, params ?? {});
  }
  const code = notificationCode as NotificationCode;
  const interpolationParams = withCount(code, params);
  return {
    title: i18n.t(`notifications.${code}.title`, interpolationParams),
    description: i18n.t(`notifications.${code}.description`, interpolationParams),
  };
}

export function resolveServerFsIssueMessage(issue: ServerFsDiagnosticIssueDto): string {
  if (issue.code in enUSTranslations.serverFsIssues) {
    return i18n.t(`serverFsIssues.${issue.code}`, {
      defaultValue: issue.message,
    });
  }
  return issue.message;
}

export { i18n };
