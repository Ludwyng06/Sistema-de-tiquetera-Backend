import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { EstadoService } from './estados.service';
import { Estado } from './entities/estado.entity';
import { UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '@app/common';
import { RolesGuard } from '@app/common';
import { Roles } from '@app/common';

@Controller('estados')
export class EstadosController {
  constructor(private readonly estadoService: EstadoService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  create(@Body() createEstadoDto: { nombre: string; descripcion?: string }) {
    return this.estadoService.create(createEstadoDto);
  }

  @Get()
  findAll(): Promise<Estado[]> {
    return this.estadoService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.estadoService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  update(
    @Param('id') id: string,
    @Body() updateEstadoDto: { nombre: string; descripcion?: string },
  ) {
    return this.estadoService.update(id, updateEstadoDto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  remove(@Param('id') id: string) {
    return this.estadoService.remove(id);
  }
}
