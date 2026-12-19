import type { INestApplication } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';

const PLACEHOLDER_DATABASE_URL =
  'postgresql://estoque:estoque_local@127.0.0.1:5432/estoque?schema=public';

export async function withOpenApiApp<T>(
  callback: (app: INestApplication, document: OpenAPIObject) => T | Promise<T>,
): Promise<T> {
  process.env.DATABASE_URL ||= PLACEHOLDER_DATABASE_URL;
  process.env.NODE_ENV ||= 'test';
  process.env.LOG_LEVEL ||= 'fatal';

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module');
  const { configureApp } = await import('../src/app.setup');
  const { createOpenApiDocument } = await import('../src/openapi');

  const app = await NestFactory.create(AppModule, { logger: false });
  try {
    await configureApp(app);
    await app.init();
    const document = createOpenApiDocument(app);
    return await callback(app, document);
  } finally {
    await app.close();
  }
}
