// Ukrainian strings for the messages area (R13 part C). Terms: docs-internal/product/translations.md section 5.
import { errorsUkUA } from './messages/errors';
import { notificationsUkUA } from './messages/notifications';
import {
  clientErrorsUkUA,
  configPathReasonsUkUA,
  serverAutoStartUkUA,
  serverExitReasonUkUA,
  serverFsIssuesUkUA,
  serverStatusUkUA,
  validationUkUA,
} from './messages/other';

export const messagesUkUA = {
  errors: errorsUkUA,
  validation: validationUkUA,
  clientErrors: clientErrorsUkUA,
  notifications: notificationsUkUA,
  serverStatus: serverStatusUkUA,
  serverExitReason: serverExitReasonUkUA,
  serverAutoStart: serverAutoStartUkUA,
  serverFsIssues: serverFsIssuesUkUA,
  configPathReasons: configPathReasonsUkUA,
};
