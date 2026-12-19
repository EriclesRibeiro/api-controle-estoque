import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface RequestWithId extends Request {
  id: string;
}

export interface RequestCompletion {
  requestId: string;
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
  outcome: 'success' | 'client_error' | 'server_error';
}

export type RequestCompletionListener = (completion: RequestCompletion) => void;

/**
 * Resolve o template da rota registrada no Express (ex.: /v1/products/:productId/purchases)
 * para evitar alta cardinalidade nos logs. Para rotas inexistentes, usa o caminho requisitado.
 */
export function resolveRouteTemplate(request: Request): string {
  const route = (request as unknown as { route?: { path?: string } }).route;
  if (route && typeof route.path === 'string' && route.path.length > 0) {
    return `${request.baseUrl ?? ''}${route.path}`;
  }
  return request.originalUrl?.split('?')[0] ?? request.url;
}

/**
 * Gera o X-Request-Id (UUID v4) antes do parser JSON e dos guards, garantindo que
 * toda resposta — inclusive 400 de JSON malformado, 404 e 415 — carregue o cabeçalho.
 * Também emite exatamente um log de conclusão por requisição.
 */
@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  constructor(private readonly onCompleted?: RequestCompletionListener) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const request = req as RequestWithId;
    if (!request.id) {
      request.id = randomUUID();
    }
    res.setHeader('X-Request-Id', request.id);

    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      if (!this.onCompleted) {
        return;
      }
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const statusCode = res.statusCode;
      const outcome =
        statusCode < 400 ? 'success' : statusCode < 500 ? 'client_error' : 'server_error';
      this.onCompleted({
        requestId: request.id,
        method: request.method,
        route: resolveRouteTemplate(request),
        statusCode,
        durationMs: Number(durationMs.toFixed(3)),
        outcome,
      });
    });

    next();
  }
}
