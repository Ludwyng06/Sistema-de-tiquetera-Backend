import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Headers,
  HttpCode,
} from '@nestjs/common';
import { TiqueterasService } from './tiqueteras.service';
import { CreateTiqueteraDto } from './dto/create-tiquetera.dto';
import { UpdateTiqueteraDto } from './dto/update-tiquetera.dto';
import { JwtAuthGuard, RolesGuard, Roles } from '@app/common';
import { MovimientoDto } from './dto/movimiento.dto';
import { randomUUID } from 'crypto';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';

@ApiTags('tiqueteras')
@ApiBearerAuth()
@Controller('tiqueteras')
export class TiqueterasController {
  constructor(private readonly tiqueterasService: TiqueterasService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Crear una nueva tiquetera' })
  @ApiResponse({ status: 201, description: 'Tiquetera creada exitosamente' })
  create(
    @Body() createTiqueteraDto: CreateTiqueteraDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.tiqueterasService.create(createTiqueteraDto, key);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'cajero')
  @ApiOperation({ summary: 'Obtener todas las tiqueteras' })
  @ApiResponse({ status: 200, description: 'Lista de tiqueteras' })
  findAll() {
    return this.tiqueterasService.findAll();
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Obtener una tiquetera por ID' })
  @ApiParam({ name: 'id', description: 'ID de la tiquetera' })
  @ApiResponse({ status: 200, description: 'Tiquetera encontrada' })
  @ApiResponse({ status: 404, description: 'Tiquetera no encontrada' })
  findOne(@Param('id') id: string) {
    return this.tiqueterasService.findOne(id);
  }

  @Get('cliente/:clienteId')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Obtener tiqueteras de un cliente' })
  @ApiParam({ name: 'clienteId', description: 'ID del cliente' })
  @ApiResponse({ status: 200, description: 'Lista de tiqueteras del cliente' })
  findByCliente(@Param('clienteId') clienteId: string) {
    return this.tiqueterasService.findByCliente(clienteId);
  }

  @Get('buscar/:termino')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Buscar tiqueteras por nombre de cliente o PIN' })
  @ApiParam({ name: 'termino', description: 'Nombre, PIN o ID del cliente' })
  @ApiResponse({ status: 200, description: 'Lista de tiqueteras encontradas' })
  buscarPorTermino(@Param('termino') termino: string) {
    return this.tiqueterasService.buscarPorTermino(termino);
  }

  @Get('fecha/:fecha')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'cajero')
  @ApiOperation({
    summary: 'Obtener tiqueteras creadas en una fecha específica',
  })
  @ApiParam({ name: 'fecha', description: 'Fecha en formato YYYY-MM-DD' })
  @ApiResponse({
    status: 200,
    description: 'Lista de tiqueteras creadas en la fecha',
  })
  findByFecha(@Param('fecha') fecha: string) {
    return this.tiqueterasService.findByFecha(fecha);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Actualizar una tiquetera' })
  @ApiParam({ name: 'id', description: 'ID de la tiquetera' })
  @ApiResponse({ status: 200, description: 'Tiquetera actualizada' })
  update(
    @Param('id') id: string,
    @Body() updateTiqueteraDto: UpdateTiqueteraDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.tiqueterasService.update(id, updateTiqueteraDto, key);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Desactivar una tiquetera' })
  @ApiParam({ name: 'id', description: 'ID de la tiquetera' })
  @ApiResponse({ status: 200, description: 'Tiquetera desactivada' })
  remove(@Param('id') id: string, @Headers('idempotency-key') key?: string) {
    return this.tiqueterasService.remove(id, key);
  }

  @Post(':id/cargar')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'cajero')
  @ApiOperation({ summary: 'Cargar saldo a una tiquetera' })
  @ApiParam({ name: 'id', description: 'ID de la tiquetera' })
  @ApiResponse({ status: 200, description: 'Tiquetera recargada' })
  cargarSaldo(
    @Param('id') id: string,
    @Body() createMovimientoDto: MovimientoDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.tiqueterasService.cargarSaldo(
      id,
      createMovimientoDto.monto,
      createMovimientoDto.usuario_id || 'system',
      createMovimientoDto.descripcion,
      key,
    );
  }

  @Post(':id/consumir')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'cajero', 'mesero')
  @ApiOperation({ summary: 'Registrar consumo en una tiquetera' })
  @ApiParam({ name: 'id', description: 'ID de la tiquetera' })
  @ApiResponse({ status: 200, description: 'Consumo registrado' })
  @ApiResponse({ status: 400, description: 'Error al registrar consumo' })
  async registrarConsumo(
    @Param('id') id: string,
    @Body() createMovimientoDto: MovimientoDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const legacy = createMovimientoDto.tickets === undefined;
    const response = await this.tiqueterasService.consumir(
      id,
      createMovimientoDto,
      key ?? (legacy ? randomUUID() : undefined),
    );
    return legacy ? this.tiqueterasService.findOne(id) : response;
  }

  @Post(':id/devolver')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'cajero', 'mesero')
  devolver(
    @Param('id') id: string,
    @Body() body: MovimientoDto,
    @Headers('idempotency-key') key: string,
  ) {
    return this.tiqueterasService.devolver(id, body, key);
  }

  @Get(':id/movimientos')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Obtener historial de movimientos de una tiquetera',
  })
  @ApiParam({ name: 'id', description: 'ID de la tiquetera' })
  @ApiResponse({ status: 200, description: 'Historial de movimientos' })
  getMovimientos(@Param('id') id: string) {
    return this.tiqueterasService.getMovimientos(id);
  }

  @Post(':id/validar-consumo')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Validar si una tiquetera puede cubrir un consumo' })
  @ApiParam({ name: 'id', description: 'ID de la tiquetera' })
  @ApiResponse({ status: 200, description: 'Resultado de la validación' })
  validarConsumo(@Param('id') id: string, @Body('monto') monto: number) {
    return this.tiqueterasService.validarConsumo(id, monto);
  }
}
