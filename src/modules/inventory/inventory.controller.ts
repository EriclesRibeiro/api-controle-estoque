import { Body, Controller, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { IdempotencyKeyHeader, IdempotencyKeyPipe } from '../../common/http/idempotency-key.pipe';
import { JsonContentTypeGuard } from '../../common/http/json-content-type.guard';
import { commonResponseHeaders, writeResponseHeaders } from '../../common/http/openapi-headers';
import type { RequestWithId } from '../../common/http/request-id.middleware';
import { UuidPipe } from '../../common/http/uuid.pipe';
import { StockResponseDto } from '../catalog/dto/stock-response.dto';
import { QuantityDto } from './dto/quantity.dto';
import { InventoryService } from './inventory.service';

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  description:
    'Chave opaca, case-sensitive, com 1 a 255 caracteres ASCII visíveis (0x21–0x7E), sem espaços. Obrigatória em escritas.',
  required: true,
  schema: { type: 'string', minLength: 1, maxLength: 255, pattern: '^[\\x21-\\x7E]+$' },
};

const PRODUCT_ID_PARAM = {
  name: 'productId',
  type: String,
  format: 'uuid',
  description: 'UUID do produto.',
};

@ApiTags('estoque')
@Controller('products')
export class InventoryController {
  constructor(private readonly service: InventoryService) {}

  @Post(':productId/entries')
  @UseGuards(JsonContentTypeGuard)
  @ApiOperation({
    summary: 'Registrar entrada de estoque',
    description:
      'Incrementa o saldo do produto. A quantidade deve ser um inteiro entre 1 e 2147483647 e o saldo não pode exceder 2147483647. ' +
      'A escrita exige Idempotency-Key; sucesso, 404 e 422 são persistidos para replay.',
  })
  @ApiParam(PRODUCT_ID_PARAM)
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({
    description: 'Entrada registrada e saldo atualizado.',
    type: StockResponseDto,
    headers: writeResponseHeaders,
  })
  @ApiBadRequestResponse({
    description: 'Contrato inválido (VALIDATION_ERROR).',
    type: ErrorResponseDto,
    headers: commonResponseHeaders,
  })
  @ApiNotFoundResponse({
    description: 'Produto não encontrado (PRODUCT_NOT_FOUND), persistido.',
    type: ErrorResponseDto,
    headers: writeResponseHeaders,
  })
  @ApiConflictResponse({
    description: 'Chave reutilizada com outro conteúdo (IDEMPOTENCY_KEY_REUSED).',
    type: ErrorResponseDto,
    headers: writeResponseHeaders,
  })
  @ApiUnprocessableEntityResponse({
    description: 'Entrada excederia o saldo máximo (STOCK_LIMIT_EXCEEDED), persistido.',
    type: ErrorResponseDto,
    headers: writeResponseHeaders,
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
  async registerEntry(
    @Param('productId', UuidPipe) productId: string,
    @IdempotencyKeyHeader(IdempotencyKeyPipe) key: string,
    @Body() dto: QuantityDto,
    @Req() request: RequestWithId,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const result = await this.service.registerEntry({
      key,
      productId,
      quantity: dto.quantity,
      requestId: request.id,
    });
    response.status(result.status);
    if (result.replayed) {
      response.setHeader('Idempotency-Replayed', 'true');
    }
    return result.body;
  }

  @Post(':productId/purchases')
  @UseGuards(JsonContentTypeGuard)
  @ApiOperation({
    summary: 'Registrar compra com baixa de estoque',
    description:
      'Reduz o saldo somente quando há saldo suficiente, de forma atômica e transacional com o registro idempotente. ' +
      'A compra limita-se à baixa de estoque; não há pagamento, cliente, pedido ou expedição.',
  })
  @ApiParam(PRODUCT_ID_PARAM)
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({
    description: 'Compra registrada e saldo atualizado.',
    type: StockResponseDto,
    headers: writeResponseHeaders,
  })
  @ApiBadRequestResponse({
    description: 'Contrato inválido (VALIDATION_ERROR).',
    type: ErrorResponseDto,
    headers: commonResponseHeaders,
  })
  @ApiNotFoundResponse({
    description: 'Produto não encontrado (PRODUCT_NOT_FOUND), persistido.',
    type: ErrorResponseDto,
    headers: writeResponseHeaders,
  })
  @ApiConflictResponse({
    description: 'Chave reutilizada com outro conteúdo (IDEMPOTENCY_KEY_REUSED).',
    type: ErrorResponseDto,
    headers: writeResponseHeaders,
  })
  @ApiUnprocessableEntityResponse({
    description: 'Saldo insuficiente (INSUFFICIENT_STOCK), persistido.',
    type: ErrorResponseDto,
    headers: writeResponseHeaders,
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
  async registerPurchase(
    @Param('productId', UuidPipe) productId: string,
    @IdempotencyKeyHeader(IdempotencyKeyPipe) key: string,
    @Body() dto: QuantityDto,
    @Req() request: RequestWithId,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const result = await this.service.registerPurchase({
      key,
      productId,
      quantity: dto.quantity,
      requestId: request.id,
    });
    response.status(result.status);
    if (result.replayed) {
      response.setHeader('Idempotency-Replayed', 'true');
    }
    return result.body;
  }
}
