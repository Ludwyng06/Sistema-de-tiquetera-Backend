import { Controller, Get, Post, Body, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { OrdenesService } from './ordenes.service';
import { Orden } from './entities/orden.entity';
import { CreateOrdenDto } from './dto/create-orden.dto';
import { UpdateOrdenEstadoDto } from './dto/update-orden-estado.dto';
import { EstadoOrden } from './entities/orden.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

@Controller('ordenes')
export class OrdenesController {
  constructor(
    private readonly ordenesService: OrdenesService,
    @InjectRepository(EstadoOrden)
    private readonly estadoOrdenRepository: Repository<EstadoOrden>,
  ) {}

  @Post()
  create(@Body() createOrdenDto: CreateOrdenDto) {
    return this.ordenesService.create(createOrdenDto);
  }

  @Get('estados')
  async getEstadosOrden(): Promise<EstadoOrden[]> {
    return this.estadoOrdenRepository.find();
  }

  @Get()
  findAll(): Promise<Orden[]> {
    return this.ordenesService.findAll();
  }

  @Get('top-productos')
  getTopProductos(@Query('limit') limit?: number) {
    return this.ordenesService.getTopProductosVendidos(limit ? Number(limit) : 5);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.ordenesService.findOne(id);
  }

  @Patch(':id/estado')
  updateEstado(@Param('id') id: string, @Body() body: UpdateOrdenEstadoDto) {
    return this.ordenesService.updateEstado(id, body.estadoid);
  }

  @Post('recalcular-totales-cero')
  async recalcularTotalesCero() {
    // Buscar todas las órdenes con total 0
    const ordenesCero = await this.ordenesService.findOrdenesConTotalCero();
    let resultados: any[] = [];
    for (const orden of ordenesCero) {
      await this.ordenesService.calcularYActualizarTotal(orden.id);
      resultados.push({ id: orden.id, recalculado: true });
    }
    return { message: 'Totales recalculados', resultados };
  }
} 