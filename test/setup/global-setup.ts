import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const STATE_DIR = join(__dirname, '.state');
const DATABASE_URL_FILE = join(STATE_DIR, 'database-url');
const CONTAINER_ID_FILE = join(STATE_DIR, 'container-id');
const PROJECT_ROOT = join(__dirname, '..', '..');

export default async function globalSetup(): Promise<void> {
  const image = process.env.TEST_POSTGRES_IMAGE || 'postgres:17-alpine';
  const container = await new PostgreSqlContainer(image)
    .withDatabase('estoque_test')
    .withUsername('estoque')
    .withPassword('estoque_test')
    .start();

  try {
    const uri = container.getConnectionUri();
    const separator = uri.includes('?') ? '&' : '?';
    const databaseUrl = `${uri}${separator}schema=public&connection_limit=10`;

    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(DATABASE_URL_FILE, databaseUrl, 'utf8');
    writeFileSync(CONTAINER_ID_FILE, container.getId(), 'utf8');

    const prismaCli = join(PROJECT_ROOT, 'node_modules', 'prisma', 'build', 'index.js');
    if (!existsSync(prismaCli)) {
      throw new Error(`Prisma CLI não encontrada em ${prismaCli}`);
    }

    execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: PROJECT_ROOT,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });
  } catch (error) {
    rmSync(STATE_DIR, { recursive: true, force: true });
    await container.stop();
    throw error;
  }
}
