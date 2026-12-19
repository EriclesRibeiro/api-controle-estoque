import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const STATE_DIR = join(__dirname, '.state');
const CONTAINER_ID_FILE = join(STATE_DIR, 'container-id');

export default async function globalTeardown(): Promise<void> {
  try {
    if (existsSync(CONTAINER_ID_FILE)) {
      const containerId = readFileSync(CONTAINER_ID_FILE, 'utf8').trim();
      if (containerId) {
        try {
          execFileSync('docker', ['rm', '-f', containerId], { stdio: 'ignore' });
        } catch {
          // O container pode já ter sido removido pelo reaper do Testcontainers.
        }
      }
    }
  } finally {
    rmSync(STATE_DIR, { recursive: true, force: true });
  }
}
