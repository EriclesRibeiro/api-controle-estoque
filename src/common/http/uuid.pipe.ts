import { ArgumentMetadata, Injectable, PipeTransform } from '@nestjs/common';
import { validationError } from '../errors/api-error';

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class UuidPipe implements PipeTransform<string, string> {
  transform(value: string, metadata: ArgumentMetadata): string {
    if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
      throw validationError([
        { field: metadata.data ?? 'productId', issue: 'deve ser um UUID válido' },
      ]);
    }
    return value.toLowerCase();
  }
}
