import { RequestMethod, type INestApplication, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { NestFactory } from '@nestjs/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { createOpenApiDocument } from '../../src/openapi';
import { CatalogController } from '../../src/modules/catalog/catalog.controller';
import { InventoryController } from '../../src/modules/inventory/inventory.controller';
import { assertOpenApiResponse, loadOpenApiDocument } from '../helpers/openapi';

const HTTP_METHODS: Array<[string, RequestMethod]> = [
  ['get', RequestMethod.GET],
  ['post', RequestMethod.POST],
  ['put', RequestMethod.PUT],
  ['delete', RequestMethod.DELETE],
  ['patch', RequestMethod.PATCH],
  ['options', RequestMethod.OPTIONS],
  ['head', RequestMethod.HEAD],
];

function joinPath(...parts: string[]): string {
  const segments = parts
    .flatMap((part) => part.split('/'))
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return `/${segments.join('/')}`;
}

function toOpenApiPath(expressPath: string): string {
  return expressPath.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function collectControllerRoutes(controller: Type<unknown>, prefix = 'v1'): Set<string> {
  const controllerPath = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
  const prototype = controller.prototype as Record<string, unknown>;
  const routes = new Set<string>();

  for (const propertyName of Object.getOwnPropertyNames(prototype)) {
    if (propertyName === 'constructor') {
      continue;
    }
    const handler = prototype[propertyName];
    if (typeof handler !== 'function') {
      continue;
    }
    const methodPath = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
    const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler) as
      RequestMethod | undefined;
    if (methodPath === undefined || requestMethod === undefined) {
      continue;
    }
    const httpMethod = HTTP_METHODS.find(([, value]) => value === requestMethod)?.[0];
    if (!httpMethod) {
      throw new Error(`Método HTTP não mapeado: ${String(requestMethod)}`);
    }
    const fullPath = toOpenApiPath(joinPath(prefix, controllerPath, methodPath));
    routes.add(`${httpMethod} ${fullPath}`);
  }

  return routes;
}

function collectDocumentedOperations(): Set<string> {
  const document = loadOpenApiDocument();
  const operations = new Set<string>();
  for (const [path, pathItem] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (HTTP_METHODS.some(([name]) => name === method) && operation) {
        operations.add(`${method} ${path}`);
      }
    }
  }
  return operations;
}

async function buildDocument(): Promise<{ app: INestApplication; yaml: string }> {
  const app = await NestFactory.create(AppModule, { logger: false });
  await configureApp(app);
  await app.init();
  const document = createOpenApiDocument(app);
  const yaml = stringify(document, { lineWidth: 0, aliasDuplicateObjects: false });
  return { app, yaml };
}

describe('Contrato OpenAPI', () => {
  it('declara OpenAPI 3.0.3, versão 1.0.0, servidor local e prefixo /v1', () => {
    const document = loadOpenApiDocument();
    expect(document.openapi).toBe('3.0.3');
    expect(document.info.version).toBe('1.0.0');
    expect(document.servers).toEqual([{ url: 'http://127.0.0.1:3000' }]);
    expect(Object.keys(document.paths).length).toBeGreaterThan(0);
    for (const path of Object.keys(document.paths)) {
      expect(path.startsWith('/v1/')).toBe(true);
    }
  });

  it('documenta exatamente as rotas registradas nos controllers do Nest', () => {
    const expected = new Set([
      ...collectControllerRoutes(CatalogController),
      ...collectControllerRoutes(InventoryController),
    ]);

    expect([...expected].sort()).toEqual(
      [
        'get /v1/products/{productId}/stock',
        'post /v1/products',
        'post /v1/products/{productId}/entries',
        'post /v1/products/{productId}/purchases',
      ].sort(),
    );
    expect([...collectDocumentedOperations()].sort()).toEqual([...expected].sort());
  });

  it('openapi/openapi.yaml corresponde ao documento gerado pela aplicação', async () => {
    const { app, yaml } = await buildDocument();
    try {
      const file = join(process.cwd(), 'openapi', 'openapi.yaml');
      const committed = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trimEnd();
      expect(committed).toBe(yaml.replace(/\r\n/g, '\n').trimEnd());
    } finally {
      await app.close();
    }
  });

  it('exige Idempotency-Key e documenta os cabeçalhos de resposta nas escritas', () => {
    const document = loadOpenApiDocument();
    const writes: Array<[string, string, number]> = [
      ['post', '/v1/products', 201],
      ['post', '/v1/products/{productId}/entries', 200],
      ['post', '/v1/products/{productId}/purchases', 200],
    ];

    for (const [method, path, successStatus] of writes) {
      const operation = document.paths[path]?.[method] as
        | {
            parameters?: Array<{ name?: string; in?: string; required?: boolean }>;
            responses?: Record<string, { headers?: Record<string, unknown> }>;
          }
        | undefined;
      expect(operation).toBeDefined();

      const keyParam = operation?.parameters?.find(
        (parameter) => parameter.in === 'header' && parameter.name === 'Idempotency-Key',
      );
      expect(keyParam).toBeDefined();
      expect(keyParam?.required).toBe(true);

      const success = operation?.responses?.[String(successStatus)];
      expect(success?.headers?.['X-Request-Id']).toBeDefined();
      expect(success?.headers?.['Idempotency-Replayed']).toBeDefined();
    }
  });

  it('valida respostas de sucesso e erro contra os schemas do documento com Ajv', () => {
    const productId = '0c6b2f1e-6a0e-4e1e-9a55-3e9d2a1b7c10';

    assertOpenApiResponse('post', '/v1/products', 201, {
      id: productId,
      sku: 'ABC-123',
      stock: 0,
      createdAt: '2026-12-19T15:04:05.123Z',
    });
    assertOpenApiResponse('post', '/v1/products', 409, {
      code: 'SKU_ALREADY_EXISTS',
      message: 'Já existe um produto com este SKU.',
    });
    assertOpenApiResponse('post', '/v1/products', 400, {
      code: 'VALIDATION_ERROR',
      message: 'A requisição contém campos inválidos.',
      details: [{ field: 'sku', issue: 'deve ser uma string' }],
    });
    assertOpenApiResponse('post', '/v1/products', 415, {
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'O Content-Type deve ser application/json.',
    });

    assertOpenApiResponse('get', '/v1/products/{productId}/stock', 200, {
      productId,
      sku: 'ABC-123',
      stock: 12,
    });
    assertOpenApiResponse('get', '/v1/products/{productId}/stock', 404, {
      code: 'PRODUCT_NOT_FOUND',
      message: 'Produto não encontrado.',
    });

    assertOpenApiResponse('post', '/v1/products/{productId}/entries', 200, {
      productId,
      sku: 'ABC-123',
      stock: 22,
    });
    assertOpenApiResponse('post', '/v1/products/{productId}/entries', 422, {
      code: 'STOCK_LIMIT_EXCEEDED',
      message: 'A entrada excede o saldo máximo suportado.',
    });

    assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 200, {
      productId,
      sku: 'ABC-123',
      stock: 21,
    });
    assertOpenApiResponse('post', '/v1/products/{productId}/purchases', 422, {
      code: 'INSUFFICIENT_STOCK',
      message: 'Estoque insuficiente para a quantidade solicitada.',
    });
  });

  it('rejeita corpos que violam os schemas do documento', () => {
    const productId = '0c6b2f1e-6a0e-4e1e-9a55-3e9d2a1b7c10';

    expect(() =>
      assertOpenApiResponse('get', '/v1/products/{productId}/stock', 200, {
        productId,
        sku: 'ABC-123',
        stock: -1,
      }),
    ).toThrow(/não corresponde ao OpenAPI/);

    expect(() =>
      assertOpenApiResponse('post', '/v1/products/{productId}/entries', 200, {
        productId,
        sku: 'ABC-123',
        stock: 1.5,
      }),
    ).toThrow(/não corresponde ao OpenAPI/);

    expect(() =>
      assertOpenApiResponse('post', '/v1/products', 201, {
        id: 'nao-e-uuid',
        sku: 'ABC-123',
        stock: 0,
        createdAt: '2026-12-19T15:04:05.123Z',
      }),
    ).toThrow(/não corresponde ao OpenAPI/);

    expect(() =>
      assertOpenApiResponse('post', '/v1/products', 400, {
        message: 'sem código',
      }),
    ).toThrow(/não corresponde ao OpenAPI/);
  });
});
