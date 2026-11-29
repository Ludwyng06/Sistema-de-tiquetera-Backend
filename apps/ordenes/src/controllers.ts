import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  InternalTokenGuard,
  JwtAuthGuard,
  Roles,
  RolesGuard,
} from '@app/common';
import { ESTADOS, OrdenesService } from './ordenes.service';
import { OrdenInput } from './entities';
import { KitchenService } from './kitchen.service';

interface UserRequest {
  user: { id: string; role: string };
}
const owner = (request: UserRequest) =>
  request.user.role === 'cliente' ? request.user.id : undefined;
@Controller('ordenes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'cajero', 'mesero')
export class OrdenesController {
  constructor(private readonly service: OrdenesService) {}
  @Post() create(
    @Body() body: OrdenInput,
    @Headers('idempotency-key') key: string,
  ) {
    return this.service.create(body, key);
  }
  @Get('estados') states() {
    return ESTADOS;
  }
  @Get('top-productos') top(@Query('limit') limit: string) {
    return this.service.top(Number(limit ?? 5));
  }
  @Get('mesa/:id') mesa(@Param('id') id: string) {
    return this.service.list(undefined, 'mesaid', id);
  }
  @Get('mesero/:id') mesero(@Param('id') id: string) {
    return this.service.list(undefined, 'meseroid', id);
  }
  @Get() @Roles('admin', 'cajero', 'mesero', 'cliente') list(
    @Req() request: UserRequest,
  ) {
    return this.service.list(owner(request));
  }
  @Get(':id') @Roles('admin', 'cajero', 'mesero', 'cliente') one(
    @Param('id') id: string,
    @Req() request: UserRequest,
  ) {
    return this.service.findOne(id, owner(request));
  }
  @Post(':id/cancelar') cancel(@Param('id') id: string) {
    return this.service.cancel(id);
  }
  @Patch(':id/estado') state(
    @Param('id') id: string,
    @Body() body: { estadoid: string },
  ) {
    return this.service.state(id, body.estadoid);
  }
  @Patch(':id/cerrar') close(@Param('id') id: string) {
    return this.service.state(
      id,
      ESTADOS.find((e) => e.nombre === 'cerrada').id,
    );
  }
}
@Controller('pedidos')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'cajero', 'mesero')
export class PedidosController {
  constructor(private readonly service: OrdenesService) {}
  @Post() create(
    @Body() body: Record<string, unknown>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.service.createPedido(body, key);
  }
  @Get() list() {
    return this.service.pedidos();
  }
  @Get('orden/:id') order(@Param('id') id: string) {
    return this.service.pedidos('orden_id', id);
  }
  @Get('cliente/:id') client(@Param('id') id: string) {
    return this.service.pedidos('cliente_id', id);
  }
  @Get(':id') one(@Param('id') id: string) {
    return this.service.pedido(id);
  }
  @Patch(':id') update(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.updatePedido(id, body);
  }
  @Delete(':id') remove(@Param('id') id: string) {
    return this.service.deletePedido(id);
  }
}
@Controller('cocina')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'cajero', 'mesero')
export class CocinaController {
  constructor(private readonly kitchen: KitchenService) {}
  @Get('pedidos') list() {
    return this.kitchen.list();
  }
  @Post('pedidos/:id/listo') ready(@Param('id') id: string) {
    return this.kitchen.ready(id);
  }
}
@Controller('internal')
@UseGuards(InternalTokenGuard)
export class InternalController {
  constructor(private readonly service: OrdenesService) {}
  @Get('ordenes') projection(
    @Query('mesaId') mesaId: string,
    @Query('estado') estado: string,
  ) {
    return this.service.projection(mesaId, estado);
  }
  @Get('ordenes/:id') order(@Param('id') id: string) {
    return this.service.findOne(id);
  }
  @Get('pedidos/:id') pedido(@Param('id') id: string) {
    return this.service.pedido(id);
  }
  @Get('invariantes') invariants() {
    return this.service.invariants();
  }
}
