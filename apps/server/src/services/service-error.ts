import type { ApiErrorCode, ApiErrorParams, ApiFieldErrorsMap } from '@aegis/api-contracts';
import type { ModuleErrorCode } from '@aegis/module-api';

/** A business-rule failure a service raises; the route maps it with `sendServiceFailure`. */
export class ServiceError extends Error {
  readonly params?: ApiErrorParams;
  readonly fieldErrors?: ApiFieldErrorsMap;

  constructor(
    readonly statusCode: number,
    readonly errorCode: ApiErrorCode | ModuleErrorCode,
    message: string,
    details?: { params?: ApiErrorParams; fieldErrors?: ApiFieldErrorsMap },
  ) {
    super(message);
    this.name = 'ServiceError';
    this.params = details?.params;
    this.fieldErrors = details?.fieldErrors;
  }
}
