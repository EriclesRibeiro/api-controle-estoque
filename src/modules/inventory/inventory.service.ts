import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { buildFingerprint } from '../idempotency/fingerprint';
import { toHttpResult, type IdempotentHttpResult } from '../idempotency/idempotent-result';
import { IdempotencyService } from '../idempotency/idempotency.service';
import { InventoryRepository } from './inventory.repository';

export interface StockCommandParams {
  key: string;
  productId: string;
  quantity: number;
  requestId: string;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly repository: InventoryRepository,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(InventoryService.name);
  }

  async registerEntry(params: StockCommandParams): Promise<IdempotentHttpResult> {
    const operation = 'POST /v1/products/{productId}/entries';
    const fingerprint = buildFingerprint(operation, {
      productId: params.productId,
      quantity: params.quantity,
    });

    const outcome = await this.idempotency.execute({
      key: params.key,
      operation,
      fingerprint,
      requestId: params.requestId,
      execute: (tx) => this.repository.incrementWithinLimit(tx, params.productId, params.quantity),
    });

    return toHttpResult(
      outcome,
      {
        requestId: params.requestId,
        key: params.key,
        operation,
        productId: params.productId,
        requestedQuantity: params.quantity,
      },
      this.logger,
    );
  }

  async registerPurchase(params: StockCommandParams): Promise<IdempotentHttpResult> {
    const operation = 'POST /v1/products/{productId}/purchases';
    const fingerprint = buildFingerprint(operation, {
      productId: params.productId,
      quantity: params.quantity,
    });

    const outcome = await this.idempotency.execute({
      key: params.key,
      operation,
      fingerprint,
      requestId: params.requestId,
      execute: (tx) => this.repository.decrementIfEnough(tx, params.productId, params.quantity),
    });

    return toHttpResult(
      outcome,
      {
        requestId: params.requestId,
        key: params.key,
        operation,
        productId: params.productId,
        requestedQuantity: params.quantity,
      },
      this.logger,
    );
  }
}
