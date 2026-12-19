import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { withOpenApiApp } from './openapi-runtime';

function normalize(value: string): string {
  return value.replace(/\r\n/g, '\n').trimEnd();
}

async function main(): Promise<void> {
  const expected = await withOpenApiApp((_app, document) =>
    stringify(document, { lineWidth: 0, aliasDuplicateObjects: false }),
  );
  const file = join(process.cwd(), 'openapi', 'openapi.yaml');

  let actual: string;
  try {
    actual = await readFile(file, 'utf8');
  } catch {
    console.error('openapi/openapi.yaml ausente. Execute npm run openapi:generate.');
    process.exitCode = 1;
    return;
  }

  if (normalize(actual) !== normalize(expected)) {
    console.error(
      'openapi/openapi.yaml está desatualizado. Execute npm run openapi:generate e versione o resultado.',
    );
    process.exitCode = 1;
    return;
  }

  console.log('openapi/openapi.yaml está atualizado.');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
