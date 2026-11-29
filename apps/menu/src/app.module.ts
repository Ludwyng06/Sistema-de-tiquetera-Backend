import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CommonModule, validateConfig } from '@app/common';
import { ComidasModule } from './comidas/comidas.module';
import { ProductosModule } from './productos/productos.module';
import { CategoriasModule } from './categorias/categorias.module';
import { ConfigPreciosComidasModule } from './config-precios-comidas/config-precios-comidas.module';
import { MesasModule } from './mesas/mesas.module';
import { EstadosModule } from './estados/estados.module';
import { MenuCache, MenuCacheInterceptor } from './menu-cache';
const config = validateConfig('menu');
if (!config.redisUrl) throw new Error('menu requires REDIS_ENABLED=true');
@Module({
  imports: [
    CommonModule.forRoot(config),
    ComidasModule,
    ProductosModule,
    CategoriasModule,
    ConfigPreciosComidasModule,
    MesasModule,
    EstadosModule,
  ],
  providers: [
    MenuCache,
    { provide: APP_INTERCEPTOR, useClass: MenuCacheInterceptor },
  ],
})
export class AppModule {}
