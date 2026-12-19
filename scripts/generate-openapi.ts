import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { withOpenApiApp } from './openapi-runtime';

async function main(): Promise<void> {
  const yaml = await withOpenApiApp((_app, document) =>
    stringify(document, { lineWidth: 0, aliasDuplicateObjects: false }),
  );
  const outDir = join(process.cwd(), 'openapi');
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'openapi.yaml'), yaml, 'utf8');
  console.log('OpenAPI gerado em openapi/openapi.yaml');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
