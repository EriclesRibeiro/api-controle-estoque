import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { WriteResult } from '../idempotency/write-outcome';
import { MAX_STOCK } from './stock-rules';

interface StockRow {
  id: string;
  sku: string;
  stock: number;
}

@Injectable()
export class InventoryRepository {
  async incrementWithinLimit(
    tx: Prisma.TransactionClient,
    productId: string,
    quantity: number,
  ): Promise<WriteResult> {
    const rows = await tx.$queryRaw<StockRow[]>`
      UPDATE "products"
      SET "stock" = "stock" + ${quantity}
      WHERE "id" = ${productId}::uuid
        AND "stock" <= ${MAX_STOCK - quantity}
      RETURNING "id", "sku", "stock"
    `;

    const row = rows[0];
    if (row) {
      return {
        status: 200,
        body: { productId: row.id, sku: row.sku, stock: row.stock },
      };
    }

    const exists = await this.productExists(tx, productId);
    if (!exists) {
      return {
        status: 404,
        body: { code: 'PRODUCT_NOT_FOUND', message: 'Produto não encontrado.' },
      };
    }

    return {
      status: 422,
      body: {
        code: 'STOCK_LIMIT_EXCEEDED',
        message: 'A entrada excede o saldo máximo suportado.',
      },
    };
  }

  async decrementIfEnough(
    tx: Prisma.TransactionClient,
    productId: string,
    quantity: number,
  ): Promise<WriteResult> {
    const rows = await tx.$queryRaw<StockRow[]>`
      UPDATE "products"
      SET "stock" = "stock" - ${quantity}
      WHERE "id" = ${productId}::uuid
        AND "stock" >= ${quantity}
      RETURNING "id", "sku", "stock"
    `;

    const row = rows[0];
    if (row) {
      return {
        status: 200,
        body: { productId: row.id, sku: row.sku, stock: row.stock },
      };
    }

    const exists = await this.productExists(tx, productId);
    if (!exists) {
      return {
        status: 404,
        body: { code: 'PRODUCT_NOT_FOUND', message: 'Produto não encontrado.' },
      };
    }

    return {
      status: 422,
      body: {
        code: 'INSUFFICIENT_STOCK',
        message: 'Estoque insuficiente para a quantidade solicitada.',
      },
    };
  }

  async findStockRow(tx: Prisma.TransactionClient, productId: string): Promise<StockRow | null> {
    const rows = await tx.$queryRaw<StockRow[]>`
      SELECT "id", "sku", "stock"
      FROM "products"
      WHERE "id" = ${productId}::uuid
    `;
    return rows[0] ?? null;
  }

  private async productExists(tx: Prisma.TransactionClient, productId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "products"
      WHERE "id" = ${productId}::uuid
    `;
    return rows.length > 0;
  }
}
