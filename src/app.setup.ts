import type { INestApplication } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { RequestIdMiddleware } from './common/http/request-id.middleware';

export async function configureApp(app: INestApplication): Promise<void> {
  const logger = await app.resolve(PinoLogger, undefined, { strict: false });
  logger.setContext('HttpRequest');
  const requestIdMiddleware = new RequestIdMiddleware((completion) => {
    logger.info(
      {
        requestId: completion.requestId,
        method: completion.method,
        route: completion.route,
        statusCode: completion.statusCode,
        durationMs: completion.durationMs,
        outcome: completion.outcome,
      },
      'http.request.completed',
    );
  });
  app.use(requestIdMiddleware.use.bind(requestIdMiddleware));
  app.setGlobalPrefix('v1');
}
