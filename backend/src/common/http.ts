import type { FastifyInstance } from 'fastify';
import { AppError } from './errors.js';

export const BODY_LIMIT_BYTES = 64 * 1024;
const JSON_METHODS = new Set(['POST', 'PUT', 'PATCH']);

export function registerHttpValidation(app: FastifyInstance, allowedOrigins: readonly string[]): void {
  const origins = new Set(allowedOrigins);
  const parseJson = app.getDefaultJsonParser('error', 'error');
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    parseJson(request, body.toString(), (error, value) => {
      if (error) done(new AppError('VALIDATION_ERROR'));
      else done(null, value);
    });
  });

  app.addHook('onRequest', async (request) => {
    const { headers, method } = request;
    const expectsJson = JSON_METHODS.has(method);
    const { origin } = headers;
    if ((expectsJson || method === 'DELETE') && (!origin || origin === 'null' || !origins.has(origin))) {
      throw new AppError('ORIGIN_FORBIDDEN');
    }

    const length = Number(headers['content-length'] ?? 0);
    const hasBody = length > 0 || headers['transfer-encoding'] !== undefined;
    if (length > BODY_LIMIT_BYTES) throw new AppError('PAYLOAD_TOO_LARGE');

    if (expectsJson || hasBody) {
      const mediaType = headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
      if (mediaType !== 'application/json') throw new AppError('UNSUPPORTED_MEDIA_TYPE');
    }

    // Fastify never reads GET/HEAD bodies. Reject them instead of bypassing parsing.
    if (hasBody && (method === 'GET' || method === 'HEAD')) {
      throw new AppError('VALIDATION_ERROR');
    }

    if (method === 'DELETE' && !hasBody && headers['content-length'] !== undefined) {
      // Fastify would otherwise try to parse an empty body when both headers are present.
      delete headers['content-type'];
    }
  });
}
