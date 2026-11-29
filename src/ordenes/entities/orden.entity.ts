import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Mesa } from '../../mesas/entities/mesa.entity';
import { OrdenCliente } from './orden-cliente.entity';
import { Pedido } from '../../pedidos/entities/pedido.entity';

// Nueva entidad para estados de orden
@Entity('estados_ordenes')
export class EstadoOrden {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 30, unique: true })
  nombre: string;

  @Column({ type: 'text', nullable: true })
  descripcion: string;
}

@Entity('ordenes')
export class Orden {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  mesaid: string;

  @Column({ type: 'uuid' })
  meseroid: string;

  @Column({ type: 'uuid', nullable: true })
  estado_orden_id: string;

  @ManyToOne(() => EstadoOrden, { eager: true, nullable: true })
  @JoinColumn({ name: 'estado_orden_id' })
  estadoOrden: EstadoOrden;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  total: number;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  @ManyToOne(() => Mesa, (mesa) => mesa.ordenes)
  @JoinColumn({ name: 'mesaid' })
  mesa: Mesa;

  @ManyToOne(() => User, (user) => user.ordenes)
  @JoinColumn({ name: 'meseroid' })
  mesero: User;

  @OneToMany(() => OrdenCliente, (ordenCliente) => ordenCliente.orden)
  clientes: OrdenCliente[];

  @OneToMany(() => Pedido, (pedido) => pedido.orden)
  pedidos: Pedido[];
}
