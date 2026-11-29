import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  OneToMany,
} from 'typeorm';
import { Orden } from './orden.entity';
import { User } from '../../users/entities/user.entity';
import { TipoComida } from '../../comidas/entities/tipo-comida.entity';
import { Comida } from '../../comidas/entities/comida.entity';
import { OrdenClienteProducto } from './orden-cliente-producto.entity';

@Entity('orden_clientes')
export class OrdenCliente {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'uuid' })
  orden_id: string;

  @Column({ type: 'uuid', nullable: true })
  cliente_id: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  nombre_cliente_efectivo: string;

  @Column()
  tipo_comida_id: number;

  @Column({ nullable: true })
  comida_bandeja_id: number;

  @Column({ nullable: true })
  comida_sopa_id: number;

  @ManyToOne(() => Orden, (orden) => orden.clientes)
  @JoinColumn({ name: 'orden_id' })
  orden: Orden;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'cliente_id' })
  cliente: User;

  @ManyToOne(() => TipoComida)
  @JoinColumn({ name: 'tipo_comida_id' })
  tipoComida: TipoComida;

  @ManyToOne(() => Comida)
  @JoinColumn({ name: 'comida_bandeja_id' })
  comidaBandeja: Comida;

  @ManyToOne(() => Comida)
  @JoinColumn({ name: 'comida_sopa_id' })
  comidaSopa: Comida;

  @OneToMany(() => OrdenClienteProducto, (producto) => producto.ordenCliente)
  productosAdicionales: OrdenClienteProducto[];
}
