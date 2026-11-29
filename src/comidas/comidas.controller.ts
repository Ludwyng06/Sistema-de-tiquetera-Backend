import {
  Controller,
  Get,
  Query,
  Param,
  Body,
  Post,
  UsePipes,
  ValidationPipe,
  Put,
  Delete,
} from '@nestjs/common';
import { ComidasService } from './comidas.service';
import { CreateComidaDto } from './dto/create-comida.dto';
import { UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UpdateComidaDto } from './dto/update-comida.dto';
import {
  CreateTipoComidaDto,
  UpdateTipoComidaDto,
} from './dto/create-tipo-comida.dto';

@Controller('comidas')
export class ComidasController {
  constructor(private readonly comidasService: ComidasService) {}

  @Get('tipos')
  findAllTipos() {
    return this.comidasService.findAllTipos();
  }

  @Get()
  findAll(@Query('tipo') tipo?: string) {
    return this.comidasService.findAll(tipo);
  }

  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.comidasService.findOne(+id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @UsePipes(new ValidationPipe({ whitelist: true }))
  create(@Body() createComidaDto: CreateComidaDto) {
    return this.comidasService.create(createComidaDto);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  update(@Param('id') id: number, @Body() updateComidaDto: UpdateComidaDto) {
    return this.comidasService.update(+id, updateComidaDto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  remove(@Param('id') id: number) {
    return this.comidasService.remove(+id);
  }

  @Post('tipos')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  createTipo(@Body() body: CreateTipoComidaDto) {
    return this.comidasService.createTipo(body);
  }

  @Get('tipos/:id')
  findTipo(@Param('id') id: number) {
    return this.comidasService.findTipo(+id);
  }

  @Put('tipos/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  updateTipo(@Param('id') id: number, @Body() body: UpdateTipoComidaDto) {
    return this.comidasService.updateTipo(+id, body);
  }

  @Delete('tipos/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  removeTipo(@Param('id') id: number) {
    return this.comidasService.removeTipo(+id);
  }
}
