import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { ENV, type Env } from '../../common/config/env';
import { ApiError } from '../../common/errors/api-error';
import { databaseErrorCode, mapDatabaseError } from '../../common/errors/database-error';
import { PrismaService } from '../../database/prisma.service';
import { hashIdempotencyKey } from './idempotency-key';
import { IdempotencyRepository } from './idempotency.repository';
import type { IdempotentCommand, IdempotentOutcome } from './write-outcome';

@Injectable()
export class IdempotencyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: IdempotencyRepository,
    private readonly logger: PinoLogger,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.logger.setContext(IdempotencyService.name);
  }

  async execute(command: IdempotentCommand): Promise<IdempotentOutcome> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const reserved = await this.repository.reserve(
            tx,
            command.key,
            command.operation,
            command.fingerprint,
          );

          if (reserved) {
            const result = await command.execute(tx);
            await this.repository.finalize(tx, command.key, result.status, result.body);
            return { type: 'executed', status: result.status, body: result.body };
          }

          const record = await this.repository.find(tx, command.key);
          if (!record || record.response_status === null || record.response_body === null) {
            throw new Error('idempotency_record_incomplete');
          }

          if (
            record.operation !== command.operation ||
            record.fingerprint !== command.fingerprint
          ) {
            return { type: 'conflict' };
          }

          return {
            type: 'replayed',
            status: record.response_status,
            body: record.response_body,
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          timeout: this.env.DATABASE_TX_TIMEOUT_MS,
          maxWait: this.env.DATABASE_TX_MAX_WAIT_MS,
        },
      );
    } catch (error) {
      const databaseError = mapDatabaseError(error);
      this.logger.error(
        {
          requestId: command.requestId,
          operation: command.operation,
          keyHash: hashIdempotencyKey(command.key),
          errorName: error instanceof Error ? error.name : typeof error,
          errorCode: databaseErrorCode(error) ?? null,
          stack: databaseError ? undefined : error instanceof Error ? error.stack : undefined,
        },
        'db.transaction.failed',
      );

      if (databaseError) {
        throw databaseError;
      }
      throw new ApiError(500, 'INTERNAL_ERROR', 'Erro interno inesperado.');
    }
  }
}
