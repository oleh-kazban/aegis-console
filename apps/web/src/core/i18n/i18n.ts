import { initReactI18next } from 'react-i18next';

import i18n from 'i18next';

import { ApiError, isConnectionProblem, ValidationError } from '@aegis/api-client';
import type {
  ApiErrorCode,
  ApiErrorParams,
  ApiFieldErrorsMap,
  ServerFsDiagnosticIssueDto,
} from '@aegis/api-contracts';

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

function isKnownErrorCode(code: unknown): code is ApiErrorCode {
  return typeof code === 'string' && code in enUSTranslations.errors;
}

/** Codes whose text is plural: the param that holds the count, passed to i18next as `count`. */
const COUNT_PARAM: Partial<Record<ApiErrorCode | NotificationCode, string>> = {
  CONFIG_VALIDATION_FAILED: 'errorCount',
  MODS_BATCH_ADDED: 'addedCount',
};

function withCount(code: ApiErrorCode | NotificationCode, params?: ApiErrorParams): ApiErrorParams {
  const countParam = COUNT_PARAM[code];
  const safeParams = params ?? {};
  return countParam && countParam in safeParams
    ? { ...safeParams, count: safeParams[countParam] }
    : safeParams;
}

function translateErrorCode(code: ApiErrorCode, params?: ApiErrorParams): ToastTranslationEntry {
  const safeParams = withCount(code, params);
  return {
    title: i18n.t(`errors.${code}.title`, safeParams),
    description: i18n.t(`errors.${code}.description`, safeParams),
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
  errorCode?: ApiErrorCode;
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
    return apiMessage && SERVER_MESSAGE_PREFERRED_CODES.includes(errorCode)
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
  code: NotificationCode,
  params?: ApiErrorParams,
): ToastTranslationEntry {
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
