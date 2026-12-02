import { describe, expect, it } from 'vitest';

import { ServiceError } from './service-error';

describe('ServiceError', () => {
  it('is an Error that carries the status code, error code and message', () => {
    const err = new ServiceError(409, 'SERVER_NAME_CONFLICT', 'name taken');

    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(ServiceError);
    expect(err.statusCode).toBe(409);
    expect(err.errorCode).toBe('SERVER_NAME_CONFLICT');
    expect(err.message).toBe('name taken');
  });

  it('leaves params and fieldErrors undefined when no details are given', () => {
    const err = new ServiceError(500, 'INTERNAL_SERVER_ERROR', 'boom');

    expect(err.params).toBeUndefined();
    expect(err.fieldErrors).toBeUndefined();
  });

  it('keeps params and fieldErrors from the details argument', () => {
    const params = { port: 2302 };
    const fieldErrors = {
      gamePort: { code: 'SERVER_PORT_COLLISION', message: 'Port 2302 collides' },
    };

    const err = new ServiceError(409, 'SERVER_PORT_COLLISION', 'collides', {
      params,
      fieldErrors,
    });

    expect(err.params).toEqual(params);
    expect(err.fieldErrors).toEqual(fieldErrors);
  });
});
