import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { TipoComida } from './tipo-comida.entity';

@Entity('comidas')
export class Comida {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 100 })
  nombre: string;

  @Column({ type: 'text', nullable: true })
  descripcion: string;

  @Column({ type: 'numeric', precision: 10, scale: 2 })
  precio: number;

  @ManyToOne(() => TipoComida, (tipoComida) => tipoComida.comidas)
  @JoinColumn({ name: 'tipo_comida_id' })
  tipoComida: TipoComida;
}
