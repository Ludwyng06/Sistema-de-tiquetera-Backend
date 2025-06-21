import { Controller, Get, Query, Param, Body, Post, UsePipes, ValidationPipe, Put, Delete } from '@nestjs/common';
import { ComidasService } from './comidas.service';
import { CreateComidaDto } from './dto/create-comida.dto';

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
  @UsePipes(new ValidationPipe({ whitelist: true }))
  create(@Body() createComidaDto: CreateComidaDto) {
    return this.comidasService.create(createComidaDto);
  }

  @Put(':id')
  update(@Param('id') id: number, @Body() updateComidaDto: any) {
    return this.comidasService.update(+id, updateComidaDto);
  }

  @Delete(':id')
  remove(@Param('id') id: number) {
    return this.comidasService.remove(+id);
  }

  @Post('tipos')
  createTipo(@Body() body: any) {
    return this.comidasService.createTipo(body);
  }

  @Get('tipos/:id')
  findTipo(@Param('id') id: number) {
    return this.comidasService.findTipo(+id);
  }

  @Put('tipos/:id')
  updateTipo(@Param('id') id: number, @Body() body: any) {
    return this.comidasService.updateTipo(+id, body);
  }

  @Delete('tipos/:id')
  removeTipo(@Param('id') id: number) {
    return this.comidasService.removeTipo(+id);
  }
}
