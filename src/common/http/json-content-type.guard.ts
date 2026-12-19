import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ApiError } from '../errors/api-error';

@Injectable()
export class JsonContentTypeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const contentType = request.headers['content-type'] ?? '';
    const [mediaType] = contentType.split(';');
    if (mediaType.trim().toLowerCase() !== 'application/json') {
      throw new ApiError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'O Content-Type deve ser application/json.',
      );
    }
    return true;
  }
}
