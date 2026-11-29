import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { OrdenesService } from './ordenes.service';
import { Orden } from './entities/orden.entity';
import { CreateOrdenDto } from './dto/create-orden.dto';
import { UpdateOrdenEstadoDto } from './dto/update-orden-estado.dto';
import { EstadoOrden } from './entities/orden.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UseGuards, Req } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

interface AuthenticatedRequest {
  user: { id: string; role: string };
}

@Controller('ordenes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'cajero', 'mesero')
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
  @Roles('admin', 'cajero', 'mesero', 'cliente')
  findAll(@Req() request: AuthenticatedRequest): Promise<Orden[]> {
    return this.ordenesService.findAll(
      request.user.role === 'cliente' ? request.user.id : undefined,
    );
  }

  @Get('top-productos')
  getTopProductos(@Query('limit') limit?: number) {
    return this.ordenesService.getTopProductosVendidos(
      limit ? Number(limit) : 5,
    );
  }

  @Get(':id')
  @Roles('admin', 'cajero', 'mesero', 'cliente')
  findOne(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.ordenesService.findOne(
      id,
      request.user.role === 'cliente' ? request.user.id : undefined,
    );
  }

  @Patch(':id/estado')
  updateEstado(@Param('id') id: string, @Body() body: UpdateOrdenEstadoDto) {
    return this.ordenesService.updateEstado(id, body.estadoid);
  }

  @Post('recalcular-totales-cero')
  @Roles('admin')
  async recalcularTotalesCero() {
    // Buscar todas las órdenes con total 0
    const ordenesCero = await this.ordenesService.findOrdenesConTotalCero();
    const resultados: any[] = [];
    for (const orden of ordenesCero) {
      await this.ordenesService.calcularYActualizarTotal(orden.id);
      resultados.push({ id: orden.id, recalculado: true });
    }
    return { message: 'Totales recalculados', resultados };
  }
}
