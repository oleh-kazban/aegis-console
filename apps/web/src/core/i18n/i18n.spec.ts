import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@aegis/api-client';
import {
  apiErrorCodeSchema,
  type ServerFsDiagnosticIssueDto,
  serverFsIssueCodeSchema,
} from '@aegis/api-contracts';
import { showToast } from '@aegis/ui';

import { notifyApiError, notifySuccess, useNotificationStore } from '../notifications';

import {
  enUSTranslations,
  extractApiFieldErrors,
  resolveApiErrorMessage,
  resolveFieldErrors,
  resolveNotificationMessage,
  resolveServerFsIssueMessage,
  SERVER_MESSAGE_PREFERRED_CODES,
} from './index';

vi.mock('@aegis/ui', async importOriginal => {
  const actual = await importOriginal<typeof import('@aegis/ui')>();
  return {
    ...actual,
    showToast: {
      ...actual.showToast,
      success: vi.fn(() => 'toast-success-id'),
      error: vi.fn(() => 'toast-error-id'),
    },
  };
});

const PREFERRED_CODES = [
  'STORAGE_PATH_INVALID',
  'STORAGE_PATH_NOT_WRITABLE',
  'INVALID_STEAMCMD_PATH',
  'INSUFFICIENT_STORAGE_SPACE',
] as const;

describe('i18n Error & Notification Resolution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useNotificationStore.setState({ notifications: [] });
  });

  describe('Boundary Contract Drift Guard', () => {
    it.each(apiErrorCodeSchema.options)(
      'maps ApiErrorCode "%s" to a non-empty en-US title and description',
      code => {
        const entry = enUSTranslations.errors[code];
        expect(entry).toBeDefined();
        expect(entry.title.trim().length).toBeGreaterThan(0);
        expect(entry.description.trim().length).toBeGreaterThan(0);
      },
    );

    it.each(serverFsIssueCodeSchema.options)(
      'maps ServerFsIssueCode "%s" to a non-empty en-US diagnostic message',
      code => {
        const message = enUSTranslations.serverFsIssues[code];
        expect(message).toBeDefined();
        expect(message.trim().length).toBeGreaterThan(0);
      },
    );

    it('includes all 25 ServerFsIssueCode values including Option B relative-path and profile symlink escape codes', () => {
      expect(serverFsIssueCodeSchema.options).toHaveLength(25);
      expect(serverFsIssueCodeSchema.options).toEqual(
        expect.arrayContaining([
          'PROFILE_PATH_NOT_RELATIVE',
          'PROFILE_SYMLINK_ESCAPE',
          'MISSION_PATH_NOT_RELATIVE',
        ]),
      );
    });

    it('includes server config storage and BattlEye sync ApiErrorCode values', () => {
      expect(apiErrorCodeSchema.options).toEqual(
        expect.arrayContaining([
          'CONFIG_PATH_INVALID',
          'CONFIG_WRITE_FAILED',
          'CONFIG_BACKUP_FAILED',
          'CONFIG_RCON_PASSWORD_REQUIRED',
        ]),
      );
    });
  });

  describe('resolveApiErrorMessage', () => {
    it('interpolates parameters for known ApiErrorCode', () => {
      const err = new ApiError('Port collision', 409, {
        statusCode: 409,
        error: 'Conflict',
        errorCode: 'SERVER_PORT_COLLISION',
        message: 'Port 2302 collides',
        params: {
          port: 2302,
          occupiedBy: 'DayZ Chernarus',
          occupiedById: 'srv-1',
        },
      });

      const resolved = resolveApiErrorMessage(err);
      expect(resolved).toEqual({
        title: 'Port Collision Detected',
        description: 'Port 2302 is already in use by server "DayZ Chernarus".',
      });
    });

    it('interpolates server name and status for running lock errors', () => {
      const err = new ApiError('Locked', 409, {
        statusCode: 409,
        error: 'Conflict',
        errorCode: 'SERVER_RUNNING_DELETE_LOCKED',
        message: 'Locked',
        params: {
          id: 'srv-1',
          name: 'Namalsk Hardcore',
          status: 'running',
        },
      });

      const resolved = resolveApiErrorMessage(err);
      expect(resolved).toEqual({
        title: 'Deletion Locked',
        description: 'Cannot delete "Namalsk Hardcore" while it is running. Stop the server first.',
      });
    });

    it('falls back to apiMessage when errorCode is absent or unrecognized (GUARD-01)', () => {
      const err = new ApiError('HTTP 400', 400, {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Custom backend fallback message',
      });

      const resolved = resolveApiErrorMessage(err, 'Save Failed');
      expect(resolved).toEqual({
        title: 'Save Failed',
        description: 'Custom backend fallback message',
      });
    });

    it('falls back to Error.message for standard Error instances and default copy for non-Error values', () => {
      expect(resolveApiErrorMessage(new Error('Network timeout'), 'Request Error')).toEqual({
        title: 'Request Error',
        description: 'Network timeout',
      });

      expect(resolveApiErrorMessage(null, 'Fallback Title', 'Fallback Description')).toEqual({
        title: 'Fallback Title',
        description: 'Fallback Description',
      });
    });
  });

  describe('connection and unexpected-response messages', () => {
    const CONNECTION_TEXT = {
      title: 'Connection problem',
      description: 'Cannot reach the Aegis server. Check that it is running, then try again.',
    };

    it('shows the connection text for a network failure and a timeout', () => {
      expect(resolveApiErrorMessage(new ApiError('x', 0, undefined, 'network'))).toEqual(
        CONNECTION_TEXT,
      );
      expect(resolveApiErrorMessage(new ApiError('x', 0, undefined, 'timeout'))).toEqual(
        CONNECTION_TEXT,
      );
    });

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
      'warns that the action may still be running when a %s times out',
      method => {
        expect(
          resolveApiErrorMessage(
            Object.assign(new ApiError('x', 0, undefined, 'timeout'), { method }),
          ),
        ).toEqual({
          title: 'No answer in time',
          description:
            'The server did not answer in time. The action may still be running. Check before trying again.',
        });
      },
    );

    it('keeps the connection text when a read times out', () => {
      expect(
        resolveApiErrorMessage(
          Object.assign(new ApiError('x', 0, undefined, 'timeout'), { method: 'GET' }),
        ),
      ).toEqual(CONNECTION_TEXT);
    });

    it('keeps the connection text when a write cannot reach the server at all', () => {
      expect(
        resolveApiErrorMessage(
          Object.assign(new ApiError('x', 0, undefined, 'network'), { method: 'POST' }),
        ),
      ).toEqual(CONNECTION_TEXT);
    });

    it.each([502, 503, 504])('shows the connection text for a %i without an error code', status => {
      expect(resolveApiErrorMessage(new ApiError('proxy page', status, '<html>'))).toEqual(
        CONNECTION_TEXT,
      );
    });

    it.each([502, 503, 504])(
      'does not use the connection text for a %i with an error code',
      status => {
        const err = new ApiError('Name taken', status, {
          errorCode: 'SERVER_NAME_CONFLICT',
          message: 'Exists',
          params: { name: 'Namalsk' },
        });

        expect(resolveApiErrorMessage(err).title).toBe('Server Name Conflict');
      },
    );

    it('ignores the fallback title for a connection problem', () => {
      expect(
        resolveApiErrorMessage(new ApiError('x', 0, undefined, 'network'), 'Save Failed').title,
      ).toBe('Connection problem');
    });

    it('shows the unexpected-response text for an unexpected-response error', () => {
      expect(
        resolveApiErrorMessage(new ApiError('x', 200, undefined, 'unexpected-response')),
      ).toEqual({
        title: 'Unexpected response',
        description:
          'The Aegis server sent an answer the app cannot read. Try again, and check any proxy in front of the server.',
      });
    });

    it('never shows "HTTP request failed" for an ApiError with no body and no code', () => {
      const resolved = resolveApiErrorMessage(
        new ApiError('HTTP request failed with status 500', 500),
        'Save Failed',
        'Try again later.',
      );

      expect(resolved).toEqual({ title: 'Save Failed', description: 'Try again later.' });
    });

    it('uses the default fallback copy for an ApiError 500 with no body', () => {
      const resolved = resolveApiErrorMessage(
        new ApiError('HTTP request failed with status 500', 500),
      );

      expect(JSON.stringify(resolved)).not.toContain('HTTP request failed');
      expect(resolved.description).toBe('An unexpected error occurred. Please try again.');
    });

    it('still shows the message of a plain Error', () => {
      expect(resolveApiErrorMessage(new Error('Boom'), 'Failed')).toEqual({
        title: 'Failed',
        description: 'Boom',
      });
    });

    it('describes CONNECTION_RESTORED as a notification', () => {
      expect(resolveNotificationMessage('CONNECTION_RESTORED')).toEqual({
        title: 'Connection restored',
        description: 'The Aegis server is reachable again.',
      });
    });
  });

  describe('server message for the storage path codes (TD-WEB-009)', () => {
    it('lists the four general-text codes', () => {
      expect([...SERVER_MESSAGE_PREFERRED_CODES].sort()).toEqual([
        'INSUFFICIENT_STORAGE_SPACE',
        'INVALID_STEAMCMD_PATH',
        'STORAGE_PATH_INVALID',
        'STORAGE_PATH_NOT_WRITABLE',
      ]);
    });

    it.each(PREFERRED_CODES)(
      'uses the server message as the description for %s, keeping the catalog title',
      code => {
        const err = new ApiError('x', 400, {
          errorCode: code,
          message: 'Path must be an absolute filesystem path.',
        });

        expect(resolveApiErrorMessage(err)).toEqual({
          title: enUSTranslations.errors[code].title,
          description: 'Path must be an absolute filesystem path.',
        });
      },
    );

    it.each(PREFERRED_CODES)(
      'falls back to the catalog description for %s when the server sent no message',
      code => {
        const err = new ApiError('x', 400, { errorCode: code });

        expect(resolveApiErrorMessage(err)).toEqual(enUSTranslations.errors[code]);
      },
    );

    it('falls back to the catalog description when the server message is empty', () => {
      const err = new ApiError('x', 400, { errorCode: 'STORAGE_PATH_INVALID', message: '' });

      expect(resolveApiErrorMessage(err).description).toBe(
        enUSTranslations.errors.STORAGE_PATH_INVALID.description,
      );
    });

    it('keeps the catalog text for other codes even when the server sent a message', () => {
      const err = new ApiError('x', 409, {
        errorCode: 'SERVER_NAME_CONFLICT',
        message: 'Server says something else',
        params: { name: 'Namalsk' },
      });

      expect(resolveApiErrorMessage(err).description).toBe(
        'A server named "Namalsk" already exists. Please choose a unique name.',
      );
    });
  });

  describe('resolveFieldErrors & extractApiFieldErrors', () => {
    it('translates known validation and conflict issue codes with parameter interpolation and preserves unknown codes', () => {
      const fieldErrors = resolveFieldErrors({
        name: { code: 'REQUIRED', message: 'Name is required' },
        duplicateName: {
          code: 'SERVER_NAME_CONFLICT',
          message: 'Duplicate',
          params: { name: 'DayZ Local' },
        },
        collidingPort: {
          code: 'SERVER_PORT_COLLISION',
          message: 'Port collision',
          params: { port: 2302, occupiedBy: 'DayZ Local', occupiedById: 'srv-1' },
        },
        rconPassword: {
          code: 'STRING_TOO_SHORT',
          message: 'Too short',
          params: { min: 6 },
        },
        gamePort: {
          code: 'NUMBER_TOO_SMALL',
          message: 'Too small',
          params: { min: 1024 },
        },
        installPath: {
          code: 'PATH_TRAVERSAL_FORBIDDEN',
          message: 'Traversal',
        },
        customField: {
          code: 'UNKNOWN_CUSTOM_CODE',
          message: 'Raw server validation message',
        },
        maxPlayers: {
          code: 'INVALID_VALUE',
          message: 'Max players must be between 1 and 200',
        },
      });

      expect(fieldErrors).toEqual({
        name: 'This field is required.',
        duplicateName: 'A server named "DayZ Local" already exists.',
        collidingPort: 'Port 2302 is already in use by server "DayZ Local".',
        rconPassword: 'Must be at least 6 characters.',
        gamePort: 'Port must be between 1024 and 65535.',
        installPath: 'Path traversal (..) is not permitted.',
        customField: 'Raw server validation message',
        maxPlayers: 'Max players must be between 1 and 200',
      });
    });

    it('returns an empty object when fieldErrors is undefined', () => {
      expect(resolveFieldErrors(undefined)).toEqual({});
    });

    it('extracts fieldErrors from ApiError instances and plain error objects via extractApiFieldErrors', () => {
      const apiErr = new ApiError('Conflict', 409, {
        statusCode: 409,
        error: 'Conflict',
        errorCode: 'SERVER_NAME_CONFLICT',
        message: 'Exists',
        fieldErrors: {
          name: {
            code: 'SERVER_NAME_CONFLICT',
            message: 'Exists',
            params: { name: 'Namalsk' },
          },
        },
      });
      expect(extractApiFieldErrors(apiErr)).toEqual({
        name: {
          code: 'SERVER_NAME_CONFLICT',
          message: 'Exists',
          params: { name: 'Namalsk' },
        },
      });

      const plainObj = {
        fieldErrors: {
          gamePort: {
            code: 'SERVER_PORT_COLLISION',
            message: 'In use',
            params: { port: 2302, occupiedBy: 'Local' },
          },
        },
      };
      expect(extractApiFieldErrors(plainObj)).toEqual(plainObj.fieldErrors);

      expect(extractApiFieldErrors(new Error('No field errors'))).toBeUndefined();
      expect(extractApiFieldErrors(null)).toBeUndefined();
    });
  });

  describe('install path warning notifications (AC-5)', () => {
    it('describes SERVER_INSTALL_PATH_MISSING with the path', () => {
      expect(
        resolveNotificationMessage('SERVER_INSTALL_PATH_MISSING', { path: 'D:/dayz' }),
      ).toEqual({
        title: 'Install folder not found',
        description:
          'The folder "D:/dayz" does not exist yet. The server is saved; prepare it later.',
      });
    });

    it('describes SERVER_EXECUTABLE_MISSING with the path', () => {
      expect(resolveNotificationMessage('SERVER_EXECUTABLE_MISSING', { path: 'D:/dayz' })).toEqual({
        title: 'Server files not found',
        description:
          '"D:/dayz" has no DayZ server executable yet. The server is saved; install the server files later.',
      });
    });

    it('has a notification entry for every server warning code the API can return', () => {
      for (const code of ['SERVER_INSTALL_PATH_MISSING', 'SERVER_EXECUTABLE_MISSING'] as const) {
        const entry = enUSTranslations.notifications[code];
        expect(entry.title.trim().length).toBeGreaterThan(0);
        expect(entry.description.trim().length).toBeGreaterThan(0);
      }
    });
  });

  describe('resolveNotificationMessage, notifySuccess, and notifyApiError', () => {
    it('resolves CRUD notification messages and invokes showToast.success', () => {
      expect(resolveNotificationMessage('SERVER_CREATED', { name: 'Livonia 1PP' })).toEqual({
        title: 'Server Created',
        description: 'Server "Livonia 1PP" has been created successfully.',
      });
      expect(resolveNotificationMessage('SERVER_CONFIG_SAVED', { name: 'Livonia 1PP' })).toEqual({
        title: 'serverDZ.cfg Saved',
        description: 'serverDZ.cfg for "Livonia 1PP" was validated and written to disk.',
      });
      expect(resolveNotificationMessage('SERVER_CONFIG_CREATED', { name: 'Livonia 1PP' })).toEqual({
        title: 'serverDZ.cfg Created',
        description: 'serverDZ.cfg for "Livonia 1PP" was created from the Aegis template.',
      });
      expect(resolveNotificationMessage('SERVER_CONFIG_RESTORED', { name: 'Livonia 1PP' })).toEqual(
        {
          title: 'Revision Restored',
          description:
            'The selected revision of serverDZ.cfg for "Livonia 1PP" was written to disk.',
        },
      );

      const id = notifySuccess('SERVER_UPDATED', { name: 'Deer Isle' }, 4000);
      expect(id).toBe('toast-success-id');
      expect(showToast.success).toHaveBeenCalledWith(
        'Settings Saved',
        'Configuration for "Deer Isle" has been updated successfully.',
        4000,
      );
    });

    it('resolves ApiError and invokes showToast.error via notifyApiError', () => {
      const err = new ApiError('Conflict', 409, {
        statusCode: 409,
        error: 'Conflict',
        errorCode: 'SERVER_NAME_CONFLICT',
        message: 'Exists',
        params: { name: 'Chernarus Vanilla' },
      });

      const id = notifyApiError(err, 'Create Failed');
      expect(id).toBe('toast-error-id');
      expect(showToast.error).toHaveBeenCalledWith(
        'Server Name Conflict',
        'A server named "Chernarus Vanilla" already exists. Please choose a unique name.',
        undefined,
      );
    });
  });

  describe('resolveServerFsIssueMessage', () => {
    it('resolves known ServerFsIssueCode values from the en-US translation catalog', () => {
      expect(
        resolveServerFsIssueMessage({
          target: 'installPath',
          severity: 'error',
          code: 'EXECUTABLE_MISSING',
          message: 'Raw backend executable error message',
          path: 'C:\\DayZServer\\DayZServer_x64.exe',
        }),
      ).toBe(enUSTranslations.serverFsIssues.EXECUTABLE_MISSING);

      expect(
        resolveServerFsIssueMessage({
          target: 'battleyePath',
          severity: 'warning',
          code: 'BATTLEYE_DIR_MISSING',
          message: 'Raw backend BattlEye warning',
        }),
      ).toBe(enUSTranslations.serverFsIssues.BATTLEYE_DIR_MISSING);
    });

    it('falls back to raw issue.message when an unmapped issue code arrives at runtime', () => {
      const unknownIssue = {
        target: 'missionPath',
        severity: 'error',
        code: 'FUTURE_UNKNOWN_FS_CODE',
        message: 'Diagnostic fallback from newer backend',
      } as unknown as ServerFsDiagnosticIssueDto;

      expect(resolveServerFsIssueMessage(unknownIssue)).toBe(
        'Diagnostic fallback from newer backend',
      );
    });
  });
});
