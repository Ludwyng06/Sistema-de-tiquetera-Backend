import {
  ArgumentsHost,
  Body,
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  Headers,
  Param,
  Post,
  Query,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  InternalTokenGuard,
  JwtAuthGuard,
  requestId,
  Roles,
  RolesGuard,
} from '@app/common';
import { CajaService, PagoInput } from './caja.service';
import { CajaLog } from './entities';
import { NoLeaderException } from './lease.service';

// An interface keeps the global whitelist from stripping TypeORM-only metadata.
type ReplicationInput = Pick<CajaLog, 'epoch' | 'seq' | 'operacion'>;

// Common's error filter deliberately selects fields; keep the leader hint here.
@Catch(NoLeaderException)
export class LeaderFilter implements ExceptionFilter {
  catch(error: NoLeaderException, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse()
      .status(503)
      .json({
        statusCode: 503,
        ...(error.getResponse() as object),
        requestId: requestId(),
      });
  }
}
@Controller('pagos')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'cajero')
@UseFilters(LeaderFilter)
export class PagosController {
  constructor(private readonly caja: CajaService) {}
  @Post() pay(
    @Body() body: PagoInput,
    @Headers('idempotency-key') key: string,
  ) {
    return this.caja.pay(body, key);
  }
  @Post(':id/reembolsar') refund(
    @Param('id') id: string,
    @Headers('idempotency-key') key: string,
  ) {
    return this.caja.refund(id, key);
  }
  @Post(':id/cancelar') cancel(
    @Param('id') id: string,
    @Headers('idempotency-key') key: string,
  ) {
    return this.caja.refund(id, key);
  }
  @Get('fecha') date(@Query('fecha') fecha: string) {
    return this.caja.list(fecha);
  }
  @Get('pedido/:id') pedido(@Param('id') id: string) {
    return this.caja.list(undefined, id);
  }
  @Get() all() {
    return this.caja.list();
  }
}
@Controller('caja')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'cajero')
@UseFilters(LeaderFilter)
export class CajaController {
  constructor(private readonly caja: CajaService) {}
  @Get('cierre') get(@Query('fecha') fecha: string) {
    return this.caja.summary(fecha);
  }
  @Post('cierre') close(
    @Body() body: { fecha: string },
    @Headers('idempotency-key') key: string,
  ) {
    return this.caja.close(body.fecha, key);
  }
}
@Controller('internal')
@UseGuards(InternalTokenGuard)
@UseFilters(LeaderFilter)
export class InternalController {
  constructor(private readonly caja: CajaService) {}
  @Post('pagos') pay(
    @Body() body: PagoInput,
    @Headers('idempotency-key') key: string,
  ) {
    return this.caja.pay(body, key);
  }
  @Post('pagos/:id/reembolsar') refund(
    @Param('id') id: string,
    @Headers('idempotency-key') key: string,
  ) {
    return this.caja.refund(id, key);
  }
  @Post('replicar') replicate(@Body() entry: ReplicationInput) {
    return this.caja.replicate(entry);
  }
  @Get('log') log(@Query('desde') desde: string) {
    return this.caja.log(Number(desde ?? 0));
  }
  @Get('invariantes') invariants() {
    return this.caja.invariants();
  }
}
