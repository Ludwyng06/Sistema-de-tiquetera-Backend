import { Module } from '@nestjs/common';
import { MenuRepositoryModule } from '../menu-persistence';
import { ComidasService } from './comidas.service';
import { ComidasController } from './comidas.controller';
import { Comida } from './entities/comida.entity';
import { TipoComida } from './entities/tipo-comida.entity';

@Module({
  imports: [MenuRepositoryModule.forFeature([Comida, TipoComida])],
  controllers: [ComidasController],
  providers: [ComidasService],
})
export class ComidasModule {}
