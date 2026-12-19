import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ApiError } from '../../common/errors/api-error';
import { buildFingerprint } from '../idempotency/fingerprint';
import { toHttpResult, type IdempotentHttpResult } from '../idempotency/idempotent-result';
import { IdempotencyService } from '../idempotency/idempotency.service';
import { CatalogRepository } from './catalog.repository';
import { normalizeSku } from './sku';

export interface CreateProductParams {
  key: string;
  sku: unknown;
  requestId: string;
}

export interface StockView {
  productId: string;
  sku: string;
  stock: number;
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly repository: CatalogRepository,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(CatalogService.name);
  }

  async createProduct(params: CreateProductParams): Promise<IdempotentHttpResult> {
    const sku = normalizeSku(params.sku);
    const operation = 'POST /v1/products';
    const fingerprint = buildFingerprint(operation, { sku: sku.canonical });

    const outcome = await this.idempotency.execute({
      key: params.key,
      operation,
      fingerprint,
      requestId: params.requestId,
      execute: (tx) => this.repository.insertIfSkuAbsent(tx, sku),
    });

    return toHttpResult(
      outcome,
      { requestId: params.requestId, key: params.key, operation },
      this.logger,
    );
  }

  async getStock(productId: string): Promise<StockView> {
    const row = await this.repository.findStock(productId);
    if (!row) {
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produto não encontrado.');
    }
    return { productId: row.id, sku: row.sku, stock: row.stock };
  }
}
