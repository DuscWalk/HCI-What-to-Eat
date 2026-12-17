import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

const errors = {
  VALIDATION_ERROR: [400, 'Invalid request.'],
  SESSION_REQUIRED: [401, 'A valid session is required.'],
  INVALID_CREDENTIALS: [401, '账号或密码不正确。'],
  ORIGIN_FORBIDDEN: [403, 'Request origin is not allowed.'],
  NOT_FOUND: [404, 'Resource not found.'],
  REQUEST_ID_REUSED: [409, 'The request ID was used for a different selection.'],
  USERNAME_TAKEN: [409, '这个账号已被使用。'],
  CANDIDATE_LIMIT_REACHED: [409, 'The candidate limit has been reached.'],
  CANDIDATE_GROUP_LIMIT_REACHED: [409, 'The candidate group limit has been reached.'],
  CANDIDATE_POLICY_PENDING: [409, 'The candidate policy is not configured.'],
  CANDIDATE_STATE_CONFLICT: [409, 'The candidate is not in the required state.'],
  OFFER_NOT_SELECTABLE: [409, 'The offer cannot be selected.'],
  RECORD_DELETED: [410, 'The record has been deleted.'],
  PAYLOAD_TOO_LARGE: [413, 'The request body exceeds 64 KiB.'],
  UNSUPPORTED_MEDIA_TYPE: [415, 'Content-Type must be application/json.'],
  DATABASE_BUSY: [503, 'The database is busy. Try again shortly.'],
  INTERNAL_ERROR: [500, 'An unexpected error occurred.'],
} as const;

export type ErrorCode = keyof typeof errors;
export type ErrorDetail = { path: string; code: string };

export class AppError extends Error {
  readonly statusCode: (typeof errors)[ErrorCode][0];

  constructor(
    readonly code: ErrorCode,
    readonly details: readonly ErrorDetail[] = [],
  ) {
    super(errors[code][1]);
    this.name = 'AppError';
    this.statusCode = errors[code][0];
  }
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler(() => {
    throw new AppError('NOT_FOUND');
  });

  app.setErrorHandler((error, _request, reply) => {
    let mapped: AppError;
    if (error instanceof AppError) {
      mapped = error;
    } else if (error instanceof ZodError) {
      mapped = new AppError('VALIDATION_ERROR', error.issues.map((issue) => ({
        path: issue.path.join('.'),
        code: issue.code.toUpperCase(),
      })));
    } else if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      mapped = new AppError('PAYLOAD_TOO_LARGE');
    } else if (error.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      mapped = new AppError('UNSUPPORTED_MEDIA_TYPE');
    } else if (error.code === 'FST_ERR_CTP_INVALID_CONTENT_LENGTH' || error.validation) {
      mapped = new AppError('VALIDATION_ERROR');
    } else {
      mapped = new AppError('INTERNAL_ERROR');
    }

    const { code, details, statusCode } = mapped;
    const message = errors[code][1];
    return reply.code(statusCode).send({
      error: { code, message, ...(details.length > 0 ? { details } : {}) },
    });
  });
}
