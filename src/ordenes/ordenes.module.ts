import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Orden } from './entities/orden.entity';
import { OrdenesService } from './ordenes.service';
import { OrdenesController } from './ordenes.controller';
import { OrdenCliente } from './entities/orden-cliente.entity';
import { OrdenClienteProducto } from './entities/orden-cliente-producto.entity';
import { MesasModule } from '../mesas/mesas.module';
import { EstadosModule } from '../estados/estados.module';
import { TiqueterasModule } from '../tiqueteras/tiqueteras.module';
import { EstadoOrden } from './entities/orden.entity';
import { CommonModule } from '../common/common.module';
import { ConfigPreciosComidasModule } from '../config-precios-comidas/config-precios-comidas.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Orden,
      OrdenCliente,
      OrdenClienteProducto,
      EstadoOrden,
    ]),
    MesasModule,
    EstadosModule,
    TiqueterasModule,
    CommonModule,
    ConfigPreciosComidasModule,
  ],
  providers: [OrdenesService],
  controllers: [OrdenesController],
  exports: [OrdenesService],
})
export class OrdenesModule {}
