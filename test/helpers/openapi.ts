import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

interface OpenApiPathItem {
  [method: string]: unknown;
}

export interface OpenApiDocumentLike {
  openapi: string;
  info: { title: string; version: string };
  servers?: Array<{ url: string }>;
  paths: Record<string, OpenApiPathItem>;
  components?: Record<string, unknown>;
}

let cachedDocument: OpenApiDocumentLike | null = null;

export function loadOpenApiDocument(): OpenApiDocumentLike {
  if (!cachedDocument) {
    const file = join(process.cwd(), 'openapi', 'openapi.yaml');
    cachedDocument = parse(readFileSync(file, 'utf8')) as OpenApiDocumentLike;
  }
  return cachedDocument;
}

const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);

let schemaRegistered = false;

function escapePointer(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

export function assertOpenApiResponse(
  method: string,
  path: string,
  status: number,
  body: unknown,
): void {
  const document = loadOpenApiDocument();
  if (!schemaRegistered) {
    ajv.addSchema(document as unknown as object, 'openapi');
    schemaRegistered = true;
  }

  const pointer =
    `/paths/${escapePointer(path)}/${method}/responses/${status}` +
    `/content/application~1json/schema`;
  const validate = ajv.getSchema(`openapi#${pointer}`);
  if (!validate) {
    throw new Error(`Schema OpenAPI não encontrado para ${method.toUpperCase()} ${path} ${status}`);
  }
  if (!validate(body)) {
    throw new Error(
      `Resposta não corresponde ao OpenAPI para ${method.toUpperCase()} ${path} ${status}: ` +
        ajv.errorsText(validate.errors),
    );
  }
}
