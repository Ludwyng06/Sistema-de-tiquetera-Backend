import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InternalTokenGuard } from '@app/common';
import { MovimientoDto } from './dto/movimiento.dto';
import { TiqueterasService } from './tiqueteras.service';

@Controller('internal/tiqueteras')
@UseGuards(InternalTokenGuard)
export class InternalTiqueterasController {
  constructor(private readonly service: TiqueterasService) {}

  @Get('cliente/:id')
  porCliente(@Param('id') id: string) {
    return this.service.findByCliente(id);
  }

  @Post(':id/consumir')
  @HttpCode(200)
  consumir(
    @Param('id') id: string,
    @Body() body: MovimientoDto,
    @Headers('idempotency-key') key: string,
  ) {
    return this.service.consumir(id, body, key);
  }

  @Post(':id/devolver')
  @HttpCode(200)
  devolver(
    @Param('id') id: string,
    @Body() body: MovimientoDto,
    @Headers('idempotency-key') key: string,
  ) {
    return this.service.devolver(id, body, key);
  }
}
