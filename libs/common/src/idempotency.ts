import { BadRequestException, Injectable } from '@nestjs/common';
import {
  Column,
  CreateDateColumn,
  DataSource,
  Entity,
  EntityManager,
  PrimaryColumn,
} from 'typeorm';

@Entity('idempotency_keys')
export class IdempotencyKey {
  @PrimaryColumn({ type: 'varchar', length: 255 }) key: string;
  @Column({ type: 'jsonb' }) response: unknown;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

@Injectable()
export class IdempotencyService {
  constructor(private readonly dataSource: DataSource) {}

  // The operation MUST use this manager for all DB writes. External side effects
  // require their own idempotency key/outbox and cannot be rolled back by Postgres.
  // Callers scope keys by principal and operation; store status/body together if needed.
  async execute<T>(
    key: string,
    operation: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    if (!key?.trim() || key.length > 255)
      throw new BadRequestException('Invalid Idempotency-Key');
    return this.dataSource.transaction(async (manager) => {
      // Transaction advisory lock works across replicas; hash collisions only serialize.
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [key],
      );
      const repository = manager.getRepository(IdempotencyKey);
      const previous = await repository.findOneBy({ key });
      if (previous) return previous.response as T;
      const response = await operation(manager);
      if (response === undefined)
        throw new Error('Idempotent responses must be JSON serializable');
      const stored = JSON.parse(JSON.stringify(response)) as T;
      await repository.insert({ key, response: stored as object });
      return stored;
    });
  }
}
