import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ComidasService } from './comidas.service';
import { ComidasController } from './comidas.controller';
import { Comida } from './entities/comida.entity';
import { TipoComida } from './entities/tipo-comida.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Comida, TipoComida])],
  controllers: [ComidasController],
  providers: [ComidasService],
})
export class ComidasModule {}
