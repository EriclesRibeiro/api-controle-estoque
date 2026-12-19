import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule } from '@nestjs/swagger';
import { Logger as NestPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { EnvValidationError, parseEnv } from './common/config/env';
import { createOpenApiDocument } from './openapi';

function writeFatal(payload: Record<string, unknown> & { event: string }): void {
  process.stdout.write(
    `${JSON.stringify({
      level: 'fatal',
      time: new Date().toISOString(),
      msg: payload.event,
      ...payload,
    })}\n`,
  );
}

async function bootstrap(): Promise<void> {
  let env;
  try {
    env = parseEnv();
  } catch (error) {
    if (error instanceof EnvValidationError) {
      writeFatal({ event: 'config.invalid', issues: error.issues });
      process.exit(1);
    }
    throw error;
  }

  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(NestPinoLogger));
  await configureApp(app);

  if (env.DOCS_ENABLED) {
    const document = createOpenApiDocument(app);
    SwaggerModule.setup('docs', app, document, { jsonDocumentUrl: '/docs-json' });
  }

  app.enableShutdownHooks();
  await app.listen(env.PORT, env.HOST);

  const logger = await app.resolve(PinoLogger, undefined, { strict: false });
  logger.setContext('Bootstrap');
  logger.info(
    {
      event: 'app.started',
      host: env.HOST,
      port: env.PORT,
      docsEnabled: env.DOCS_ENABLED,
      version: '1.0.0',
    },
    'app.started',
  );
}

bootstrap().catch((error: unknown) => {
  writeFatal({
    event: 'app.boot_failed',
    errorName: error instanceof Error ? error.name : typeof error,
  });
  process.exit(1);
});
