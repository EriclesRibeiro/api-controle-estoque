import { PinoLogger } from 'nestjs-pino';
import { ApiError } from '../../common/errors/api-error';
import { hashIdempotencyKey } from './idempotency-key';
import type { IdempotentOutcome } from './write-outcome';

export interface IdempotentHttpResult {
  status: number;
  body: unknown;
  replayed: boolean;
}

export interface OutcomeContext {
  requestId: string;
  key: string;
  operation: string;
  productId?: string;
  requestedQuantity?: number;
}

export function toHttpResult(
  outcome: IdempotentOutcome,
  context: OutcomeContext,
  logger: PinoLogger,
): IdempotentHttpResult {
  const keyHash = hashIdempotencyKey(context.key);

  if (outcome.type === 'conflict') {
    logger.warn(
      { requestId: context.requestId, keyHash, operation: context.operation },
      'idempotency.conflict',
    );
    throw new ApiError(
      409,
      'IDEMPOTENCY_KEY_REUSED',
      'A chave de idempotência já foi utilizada com outro conteúdo.',
    );
  }

  if (outcome.type === 'replayed') {
    logger.info(
      {
        requestId: context.requestId,
        keyHash,
        operation: context.operation,
        originalStatus: outcome.status,
      },
      'idempotency.replay',
    );
  }

  if (outcome.type === 'executed' && outcome.status >= 400) {
    const body = outcome.body as { code?: string } | null;
    logger.info(
      {
        requestId: context.requestId,
        code: body?.code ?? null,
        operation: context.operation,
        productId: context.productId,
        requestedQuantity: context.requestedQuantity,
      },
      'domain.rejection',
    );
  }

  return {
    status: outcome.status,
    body: outcome.body,
    replayed: outcome.type === 'replayed',
  };
}
