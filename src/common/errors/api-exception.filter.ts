import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import {
  IDEMPOTENCY_KEY_PATTERN,
  hashIdempotencyKey,
} from '../../modules/idempotency/idempotency-key';
import { ApiError } from './api-error';
import { databaseErrorCode, mapDatabaseError } from './database-error';
import { resolveRouteTemplate, type RequestWithId } from '../http/request-id.middleware';

const STATUS_CODES: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE_ENTITY',
  500: 'INTERNAL_ERROR',
  503: 'SERVICE_UNAVAILABLE',
};

interface BodyParserLikeError {
  type?: unknown;
  status?: unknown;
  statusCode?: unknown;
}

function isBodyTooLarge(exception: unknown): boolean {
  if (typeof exception !== 'object' || exception === null) {
    return false;
  }
  const candidate = exception as BodyParserLikeError;
  return candidate.type === 'entity.too.large' || candidate.status === 413;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(ApiExceptionFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<RequestWithId>();

    const apiError = this.toApiError(exception);

    const operation = `${request.method} ${resolveRouteTemplate(request)}`;

    if (apiError.status === 400 || apiError.status === 415) {
      this.logger.info(
        {
          requestId: request.id,
          operation,
          issues: apiError.details ?? [{ field: 'request', issue: apiError.message }],
        },
        'request.validation_failed',
      );
    }

    if (!(exception instanceof ApiError) && apiError.status >= 500) {
      const databaseError = mapDatabaseError(exception);
      const rawKey = request.headers['idempotency-key'];
      const keyHash =
        typeof rawKey === 'string' && IDEMPOTENCY_KEY_PATTERN.test(rawKey)
          ? hashIdempotencyKey(rawKey)
          : null;
      this.logger.error(
        {
          requestId: request.id,
          operation,
          keyHash,
          errorName: exception instanceof Error ? exception.name : typeof exception,
          errorCode: databaseErrorCode(exception) ?? null,
          stack: databaseError
            ? undefined
            : exception instanceof Error
              ? exception.stack
              : undefined,
        },
        databaseError ? 'db.transaction.failed' : 'request.failed',
      );
    }

    if (!response.headersSent) {
      response.status(apiError.status).json(apiError.toBody());
    }
  }

  private toApiError(exception: unknown): ApiError {
    if (exception instanceof ApiError) {
      return exception;
    }

    if (isBodyTooLarge(exception)) {
      return new ApiError(413, 'PAYLOAD_TOO_LARGE', 'O corpo da requisição excede o limite.');
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status === 404) {
        return new ApiError(404, 'NOT_FOUND', 'Rota não encontrada.');
      }
      if (status === 400) {
        return new ApiError(400, 'VALIDATION_ERROR', 'A requisição contém campos inválidos.');
      }
      if (status === 415) {
        return new ApiError(
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          'O Content-Type deve ser application/json.',
        );
      }
      return new ApiError(
        status,
        STATUS_CODES[status] ?? 'INTERNAL_ERROR',
        exception.message || 'Erro ao processar a requisição.',
      );
    }

    const databaseError = mapDatabaseError(exception);
    if (databaseError) {
      return databaseError;
    }

    return new ApiError(500, 'INTERNAL_ERROR', 'Erro interno inesperado.');
  }
}
