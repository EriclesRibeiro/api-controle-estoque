import { createParamDecorator, ExecutionContext, Injectable, PipeTransform } from '@nestjs/common';
import type { Request } from 'express';
import { IDEMPOTENCY_KEY_PATTERN } from '../../modules/idempotency/idempotency-key';
import { validationError } from '../errors/api-error';

@Injectable()
export class IdempotencyKeyPipe implements PipeTransform<string | undefined, string> {
  transform(value: string | undefined): string {
    if (typeof value !== 'string' || !IDEMPOTENCY_KEY_PATTERN.test(value)) {
      throw validationError([
        {
          field: 'Idempotency-Key',
          issue: 'é obrigatório e deve ter de 1 a 255 caracteres ASCII visíveis, sem espaços',
        },
      ]);
    }
    return value;
  }
}

export const IdempotencyKeyHeader = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string | undefined => {
    const request = context.switchToHttp().getRequest<Request>();
    const header = request.headers['idempotency-key'];
    return Array.isArray(header) ? header[0] : header;
  },
);
