import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import type { WriteResult } from '../idempotency/write-outcome';
import type { NormalizedSku } from './sku';

interface ProductRow {
  id: string;
  sku: string;
  stock: number;
  created_at: Date;
}

export interface StockViewRow {
  id: string;
  sku: string;
  stock: number;
}

@Injectable()
export class CatalogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async insertIfSkuAbsent(tx: Prisma.TransactionClient, sku: NormalizedSku): Promise<WriteResult> {
    const id = randomUUID();
    const rows = await tx.$queryRaw<ProductRow[]>`
      INSERT INTO "products" ("id", "sku", "sku_normalized", "stock")
      VALUES (${id}::uuid, ${sku.display}, ${sku.canonical}, 0)
      ON CONFLICT ("sku_normalized") DO NOTHING
      RETURNING "id", "sku", "stock", "created_at"
    `;

    const row = rows[0];
    if (!row) {
      return {
        status: 409,
        body: {
          code: 'SKU_ALREADY_EXISTS',
          message: 'Já existe um produto com este SKU.',
        },
      };
    }

    return {
      status: 201,
      body: {
        id: row.id,
        sku: row.sku,
        stock: row.stock,
        createdAt: row.created_at.toISOString(),
      },
    };
  }

  async findStock(productId: string): Promise<StockViewRow | null> {
    const rows = await this.prisma.$queryRaw<StockViewRow[]>`
      SELECT "id", "sku", "stock"
      FROM "products"
      WHERE "id" = ${productId}::uuid
    `;
    return rows[0] ?? null;
  }
}
