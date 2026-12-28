import { ERRORS, type ErrorBody, type ErrorCode } from '@madar/contracts';

export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    readonly code: ErrorCode,
    readonly fields?: Record<string, string>,
    options?: ErrorOptions,
  ) {
    super(code, options);
  }

  get status() {
    return ERRORS[this.code].status;
  }

  toBody(requestId: string): ErrorBody {
    return {
      error: {
        code: this.code,
        message: ERRORS[this.code].message,
        ...(this.fields && { fields: this.fields }),
        requestId,
      },
    };
  }
}
