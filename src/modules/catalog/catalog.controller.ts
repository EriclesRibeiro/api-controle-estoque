import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { commonResponseHeaders, writeResponseHeaders } from '../../common/http/openapi-headers';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { IdempotencyKeyHeader, IdempotencyKeyPipe } from '../../common/http/idempotency-key.pipe';
import { JsonContentTypeGuard } from '../../common/http/json-content-type.guard';
import type { RequestWithId } from '../../common/http/request-id.middleware';
import { UuidPipe } from '../../common/http/uuid.pipe';
import { CatalogService, type StockView } from './catalog.service';
import { CreateProductDto } from './dto/create-product.dto';
import { ProductResponseDto } from './dto/product-response.dto';
import { StockResponseDto } from './dto/stock-response.dto';

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  description:
    'Chave opaca, case-sensitive, com 1 a 255 caracteres ASCII visíveis (0x21–0x7E), sem espaços. Obrigatória em escritas.',
  required: true,
  schema: { type: 'string', minLength: 1, maxLength: 255, pattern: '^[\\x21-\\x7E]+$' },
};

@ApiTags('produtos')
@Controller('products')
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  @Post()
  @HttpCode(201)
  @UseGuards(JsonContentTypeGuard)
  @ApiOperation({
    summary: 'Criar produto',
    description:
      'Cria um produto com saldo inicial zero. O SKU é normalizado (trim e comparação sem caixa) e é único. ' +
      'A escrita exige Idempotency-Key e o resultado (inclusive 409 de SKU existente) é persistido para replay.',
  })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiCreatedResponse({
    description: 'Produto criado.',
    type: ProductResponseDto,
    headers: writeResponseHeaders,
  })
  @ApiConflictResponse({
    description:
      'SKU já cadastrado (SKU_ALREADY_EXISTS) ou chave reutilizada (IDEMPOTENCY_KEY_REUSED).',
    type: ErrorResponseDto,
    headers: writeResponseHeaders,
  })
  @ApiBadRequestResponse({
    description: 'Contrato inválido (VALIDATION_ERROR).',
    type: ErrorResponseDto,
    headers: commonResponseHeaders,
  })
  @ApiUnsupportedMediaTypeResponse({
    description: 'Content-Type diferente de application/json.',
    type: ErrorResponseDto,
    headers: commonResponseHeaders,
  })
  @ApiInternalServerErrorResponse({
    description: 'Falha inesperada.',
    type: ErrorResponseDto,
    headers: commonResponseHeaders,
  })
  @ApiServiceUnavailableResponse({
    description: 'Banco indisponível ou timeout; nenhum efeito persistido.',
    type: ErrorResponseDto,
    headers: commonResponseHeaders,
  })
  async createProduct(
    @IdempotencyKeyHeader(IdempotencyKeyPipe) key: string,
    @Body() dto: CreateProductDto,
    @Req() request: RequestWithId,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const result = await this.service.createProduct({
      key,
      sku: dto.sku,
      requestId: request.id,
    });
    response.status(result.status);
    if (result.replayed) {
      response.setHeader('Idempotency-Replayed', 'true');
    }
    return result.body;
  }

  @Get(':productId/stock')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Consultar saldo',
    description: 'Retorna o SKU e o saldo atual confirmado do produto.',
  })
  @ApiParam({ name: 'productId', type: String, format: 'uuid' })
  @ApiOkResponse({
    description: 'Saldo atual.',
    type: StockResponseDto,
    headers: commonResponseHeaders,
  })
  @ApiBadRequestResponse({
    description: 'UUID inválido (VALIDATION_ERROR).',
    type: ErrorResponseDto,
    headers: commonResponseHeaders,
  })
  @ApiNotFoundResponse({
    description: 'Produto não encontrado (PRODUCT_NOT_FOUND).',
    type: ErrorResponseDto,
    headers: commonResponseHeaders,
  })
  @ApiInternalServerErrorResponse({
    description: 'Falha inesperada.',
    type: ErrorResponseDto,
    headers: commonResponseHeaders,
  })
  @ApiServiceUnavailableResponse({
    description: 'Banco indisponível.',
    type: ErrorResponseDto,
    headers: commonResponseHeaders,
  })
  getStock(@Param('productId', UuidPipe) productId: string): Promise<StockView> {
    return this.service.getStock(productId);
  }
}
