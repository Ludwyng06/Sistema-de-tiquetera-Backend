import { DynamicModule, Module } from '@nestjs/common';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AsyncLocalStorage } from 'async_hooks';

// Every repository used by a menu write follows the manager of its idempotency
// transaction. No global DataSource mutation and no transaction state shared by requests.
export const menuTransaction = new AsyncLocalStorage<EntityManager>();
@Module({})
export class MenuRepositoryModule {
  static forFeature(
    entities: Parameters<typeof TypeOrmModule.forFeature>[0],
  ): DynamicModule {
    const providers = entities.map((entity) => ({
      provide: getRepositoryToken(entity),
      inject: [DataSource],
      useFactory: (db: DataSource) =>
        new Proxy(
          {},
          {
            get: (_target, property) => {
              const repository = (
                menuTransaction.getStore() ?? db.manager
              ).getRepository(entity);
              const value = Reflect.get(repository, property);
              return typeof value === 'function'
                ? value.bind(repository)
                : value;
            },
          },
        ),
    }));
    return {
      module: MenuRepositoryModule,
      imports: [TypeOrmModule.forFeature(entities)],
      providers,
      exports: providers.map((p) => p.provide),
    };
  }
}
