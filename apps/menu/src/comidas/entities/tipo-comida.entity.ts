import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { Comida } from './comida.entity';
// import { Exclude } from 'class-transformer';

@Entity('tipos_comidas')
export class TipoComida {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 50 })
  nombre: string;

  @Column({ type: 'text', nullable: true })
  descripcion: string;

  @OneToMany(() => Comida, (comida) => comida.tipoComida)
  // @Exclude()
  comidas: Comida[];
}
