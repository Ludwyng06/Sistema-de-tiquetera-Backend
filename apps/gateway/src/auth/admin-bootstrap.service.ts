import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { JsonLogger } from '@app/common';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, UserRole } from '../users/entities/user.entity';

@Injectable()
export class AdminBootstrapService implements OnApplicationBootstrap {
  constructor(
    private readonly db: DataSource,
    private readonly logger: JsonLogger,
  ) {}

  async onApplicationBootstrap() {
    await this.db.transaction(async (manager) => {
      // All gateway replicas serialize the check and insert on the same db_auth.
      // The transaction-scoped lock is released on commit or rollback.
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        ['gateway:first-admin:v1'],
      );
      const users = manager.getRepository(User);
      if (await users.findOneBy({ rol: UserRole.ADMIN })) return;

      const username = process.env.ADMIN_BOOTSTRAP_USERNAME?.trim();
      const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;
      if (!username || !password?.trim()) {
        this.logger.warn(
          'No se creó el primer administrador: faltan ADMIN_BOOTSTRAP_USERNAME o ADMIN_BOOTSTRAP_PASSWORD',
        );
        return;
      }
      // Never promote an existing non-admin account or replace its credentials.
      if (await users.findOneBy({ usuario: username })) {
        this.logger.warn(
          'No se creó el primer administrador: el usuario de bootstrap ya existe sin rol admin',
        );
        return;
      }
      const hash = await bcrypt.hash(password, 10);
      await users.insert({
        nombre: username,
        usuario: username,
        contrasena: hash,
        rol: UserRole.ADMIN,
        activo: true,
        cedula: null,
        pin: null,
      });
      this.logger.log('Primer administrador creado correctamente');
    });
  }
}
