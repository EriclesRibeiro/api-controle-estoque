import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';

export const OPENAPI_VERSION = '1.0.0';
export const OPENAPI_SERVER = 'http://127.0.0.1:3000';

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('API de Controle de Estoque')
    .setDescription(
      'API local para demonstração de idempotência e consistência de estoque sob concorrência. ' +
        'Uso estritamente local; sem autenticação na v1.',
    )
    .setVersion(OPENAPI_VERSION)
    .addServer(OPENAPI_SERVER)
    .addTag('produtos', 'Catálogo, criação de produto e consulta de saldo')
    .addTag('estoque', 'Entrada de estoque e compra com baixa condicional')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  document.openapi = '3.0.3';
  return document;
}
