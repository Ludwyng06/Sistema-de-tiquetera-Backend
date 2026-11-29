import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Estado } from '../../estados/entities/estado.entity';

@Entity('mesas')
export class Mesa {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'integer', unique: true })
  numero: number;

  @Column({ type: 'integer', default: 4 })
  capacidad: number;

  @Column({ type: 'varchar', length: 100, default: 'General' })
  zona: string;

  @ManyToOne(() => Estado, (estado) => estado.mesas, {
    eager: true,
    nullable: false,
  })
  @JoinColumn({ name: 'estado_id' })
  estado: Estado;

  @Column({ name: 'estado_id', type: 'uuid', nullable: false })
  estadoId: string;

  @Column({ name: 'mesero_id', type: 'uuid', nullable: true })
  meseroId: string;
  mesero: unknown;
  ordenes: unknown[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;
}
