import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';

@Entity('tiqueteras')
export class Tiquetera {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'cliente_id' })
  cliente: User;

  @Column('uuid')
  cliente_id: string;

  @Column('integer')
  saldoInicial: number;

  @Column('integer', { default: 0 })
  saldoDisponible: number;

  @Column('integer')
  total_asignado: number;

  @Column('integer', { default: 0 })
  usados: number;

  @Column('integer', { default: 0 })
  pendientes: number;

  @Column({ default: true })
  activo: boolean;

  @Column({ default: 'activa' })
  estado: string;

  @Column({ nullable: true })
  fechaVencimiento: Date;

  @Column('decimal', { precision: 10, scale: 2, default: 225000 })
  precio: number;

  @Column({ name: 'created_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  fechaCreacion: Date;

  @Column({ name: 'updated_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP', onUpdate: 'CURRENT_TIMESTAMP' })
  fechaActualizacion: Date;
}
