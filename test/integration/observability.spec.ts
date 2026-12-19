import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { closeTestPrisma, resetDatabase } from '../helpers/db';

interface LogLine {
  level: number | string;
  time?: number | string;
  msg?: string;
  event?: string;
  requestId?: string;
  [key: string]: unknown;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (typeof address === 'object' && address !== null) {
        const { port } = address;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error('Não foi possível obter uma porta livre')));
      }
    });
  });
}

function parseLogLines(output: string): LogLine[] {
  const lines: LogLine[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('{')) {
      continue;
    }
    try {
      lines.push(JSON.parse(line) as LogLine);
    } catch {
      // Ignora linhas que não sejam JSON (ex.: avisos do Node).
    }
  }
  return lines;
}

async function waitFor<T>(
  description: string,
  predicate: () => T | undefined | false,
  timeoutMs = 60000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = predicate();
    if (value) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error(`Tempo esgotado aguardando: ${description}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe('Runtime, logs estruturados e documentação local (integração)', () => {
  let child: ChildProcess | undefined;
  let stdout = '';
  let stderr = '';
  const idempotencyKey = 'chave-secreta-de-idempotencia-nao-logar';

  beforeAll(async () => {
    await resetDatabase();
    const port = await getFreePort();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(port),
      LOG_LEVEL: 'info',
      DOCS_ENABLED: 'true',
      DATABASE_URL: process.env.DATABASE_URL,
    };

    child = spawn(
      process.execPath,
      ['-r', require.resolve('ts-node/register/transpile-only'), 'src/main.ts'],
      { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
    });

    await waitFor(
      'app.started no stdout',
      () => parseLogLines(stdout).find((line) => line.event === 'app.started'),
      60000,
    );

    const baseUrl = `http://127.0.0.1:${port}`;
    const post = async (path: string, body: unknown, key?: string): Promise<Response> =>
      fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(key !== undefined ? { 'Idempotency-Key': key } : {}),
        },
        body: JSON.stringify(body),
      });

    // Criação + replay + conflito de chave.
    const created = await post('/v1/products', { sku: 'OBS-1' }, idempotencyKey);
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { id: string; sku: string; stock: number };
    expect(created.headers.get('x-request-id')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );

    const replayed = await post('/v1/products', { sku: 'obs-1' }, idempotencyKey);
    expect(replayed.status).toBe(201);
    expect(replayed.headers.get('idempotency-replayed')).toBe('true');
    expect(await replayed.json()).toEqual(createdBody);

    const conflict = await post('/v1/products', { sku: 'OUTRO' }, idempotencyKey);
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });

    // Validação (400 antes da transação).
    const invalid = await post(
      `/v1/products/${createdBody.id}/entries`,
      { quantity: 0 },
      'chave-validacao-invalida',
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    // Rejeição de domínio persistida (422).
    const rejection = await post(
      `/v1/products/${createdBody.id}/purchases`,
      { quantity: 99 },
      'chave-compra-sem-saldo',
    );
    expect(rejection.status).toBe(422);
    expect(await rejection.json()).toMatchObject({ code: 'INSUFFICIENT_STOCK' });

    // Leitura.
    const stock = await fetch(`${baseUrl}/v1/products/${createdBody.id}/stock`);
    expect(stock.status).toBe(200);
    expect(stock.headers.get('cache-control')).toBe('no-store');
    expect(await stock.json()).toEqual({
      productId: createdBody.id,
      sku: 'OBS-1',
      stock: 0,
    });

    // Documentação local habilitada por DOCS_ENABLED=true.
    const docsJson = await fetch(`${baseUrl}/docs-json`);
    expect(docsJson.status).toBe(200);
    const docsBody = (await docsJson.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(docsBody.openapi).toBe('3.0.3');
    expect(Object.keys(docsBody.paths)).toEqual(
      expect.arrayContaining([
        '/v1/products',
        '/v1/products/{productId}/stock',
        '/v1/products/{productId}/entries',
        '/v1/products/{productId}/purchases',
      ]),
    );
    const docsUi = await fetch(`${baseUrl}/docs`);
    expect(docsUi.status).toBe(200);
    expect(docsUi.headers.get('content-type')).toContain('text/html');

    // Erro 404 de rota inexistente.
    const notFound = await fetch(`${baseUrl}/v1/nao-existe`);
    expect(notFound.status).toBe(404);

    await waitFor(
      'logs http.request.completed das requisições',
      () =>
        parseLogLines(stdout).filter(
          (line) =>
            line.msg === 'http.request.completed' || line.event === 'http.request.completed',
        ).length >= 9,
      15000,
    );
  });

  afterAll(async () => {
    if (child && child.exitCode === null) {
      const closed = new Promise<void>((resolve) => {
        child?.once('close', () => resolve());
      });
      child.kill();
      await Promise.race([
        closed,
        new Promise<void>((resolve) => {
          const timer = setTimeout(() => resolve(), 5000);
          timer.unref();
        }),
      ]);
    }
    await closeTestPrisma();
  });

  it('emite logs JSON com requestId e eventos de observabilidade sem expor segredos', () => {
    const lines = parseLogLines(stdout);
    expect(stderr).toBe('');

    const started = lines.find((line) => line.event === 'app.started');
    expect(started).toMatchObject({
      level: 30,
      msg: 'app.started',
      event: 'app.started',
      host: '127.0.0.1',
      docsEnabled: true,
      version: '1.0.0',
    });
    expect(typeof started?.port).toBe('number');

    const requiredEvents = [
      'http.request.completed',
      'request.validation_failed',
      'idempotency.replay',
      'idempotency.conflict',
      'domain.rejection',
    ];
    for (const event of requiredEvents) {
      const matches = lines.filter((line) => line.event === event || line.msg === event);
      expect(matches.length).toBeGreaterThan(0);
    }

    const completed = lines.filter((line) => line.msg === 'http.request.completed');
    const completedStatuses = completed.map((line) => line.statusCode);
    expect(completedStatuses).toEqual(
      expect.arrayContaining([201, 201, 409, 400, 422, 200, 200, 404]),
    );
    for (const line of completed) {
      expect(line.requestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      expect(typeof line.method).toBe('string');
      expect(typeof line.route).toBe('string');
      expect(typeof line.statusCode).toBe('number');
      expect(typeof line.durationMs).toBe('number');
      expect(['success', 'client_error', 'server_error']).toContain(line.outcome);
    }

    const routes = completed.map((line) => line.route);
    expect(routes).toEqual(
      expect.arrayContaining([
        '/v1/products',
        '/v1/products/:productId/entries',
        '/v1/products/:productId/purchases',
        '/v1/products/:productId/stock',
      ]),
    );

    const replayLog = lines.find((line) => line.msg === 'idempotency.replay');
    expect(replayLog).toMatchObject({
      level: 30,
      requestId: expect.any(String),
      keyHash: expect.stringMatching(/^[0-9a-f]{16}$/),
      operation: 'POST /v1/products',
      originalStatus: 201,
    });

    const conflictLog = lines.find((line) => line.msg === 'idempotency.conflict');
    expect(conflictLog).toMatchObject({
      level: 40,
      requestId: expect.any(String),
      keyHash: expect.stringMatching(/^[0-9a-f]{16}$/),
      operation: 'POST /v1/products',
    });

    const validationLog = lines.find((line) => line.msg === 'request.validation_failed');
    expect(validationLog).toMatchObject({
      level: 30,
      requestId: expect.any(String),
      operation: 'POST /v1/products/:productId/entries',
      issues: expect.arrayContaining([expect.objectContaining({ field: 'quantity' })]),
    });

    const rejectionLog = lines.find((line) => line.msg === 'domain.rejection');
    expect(rejectionLog).toMatchObject({
      level: 30,
      requestId: expect.any(String),
      code: 'INSUFFICIENT_STOCK',
      operation: 'POST /v1/products/{productId}/purchases',
      requestedQuantity: 99,
    });
    expect(typeof rejectionLog?.productId).toBe('string');

    // A chave idempotente em claro e a senha do banco nunca aparecem nos logs.
    expect(stdout).not.toContain(idempotencyKey);
    expect(stdout).not.toContain('estoque_test@');
    expect(stdout).not.toMatch(/postgresql:\/\//);
    const keyHashes = lines
      .filter(
        (line) => line.event === 'idempotency.replay' || line.event === 'idempotency.conflict',
      )
      .map((line) => JSON.stringify(line));
    expect(keyHashes.every((line) => !line.includes(idempotencyKey))).toBe(true);
  });
});
