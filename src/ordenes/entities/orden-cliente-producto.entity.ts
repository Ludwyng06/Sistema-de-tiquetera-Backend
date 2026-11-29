import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { OrdenCliente } from './orden-cliente.entity';
import { Producto } from '../../productos/entities/producto.entity';

@Entity('orden_cliente_productos')
export class OrdenClienteProducto {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  orden_cliente_id: number;

  @Column({ type: 'uuid' })
  producto_id: string;

  @Column({ type: 'int', default: 1 })
  cantidad: number;

  @ManyToOne(
    () => OrdenCliente,
    (ordenCliente) => ordenCliente.productosAdicionales,
  )
  @JoinColumn({ name: 'orden_cliente_id' })
  ordenCliente: OrdenCliente;

  @ManyToOne(() => Producto)
  @JoinColumn({ name: 'producto_id' })
  producto: Producto;
}
