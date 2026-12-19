import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const databaseUrlFile = join(__dirname, '.state', 'database-url');
process.env.DATABASE_URL = readFileSync(databaseUrlFile, 'utf8').trim();
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'fatal';
process.env.DOCS_ENABLED = 'false';
process.env.DATABASE_TX_TIMEOUT_MS ||= '5000';
process.env.DATABASE_TX_MAX_WAIT_MS ||= '2000';
