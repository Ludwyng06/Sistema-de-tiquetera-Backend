import { Entity, PrimaryGeneratedColumn, Column, OneToMany, CreateDateColumn, UpdateDateColumn } from 'typeorm';
// Comentamos la importación de Orden y cambiamos la relación
// import { Orden } from '../../ordenes/entities/orden.entity';

export enum MesaEstado {
  ABIERTA = 'abierta',
  CERRADA = 'cerrada'
}

@Entity('mesas')
export class Mesa {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  numero: number;

  @Column({ nullable: true })
  nombre: string;

  @Column({
    type: 'enum',
    enum: MesaEstado,
    enumName: 'mesa_estado',
    default: MesaEstado.CERRADA
  })
  estado: MesaEstado;

  @Column({ nullable: true })
  posicion_x: number;

  @Column({ nullable: true })
  posicion_y: number;

  // Comentamos esta relación para evitar el error de circularidad
  // @OneToMany(() => Orden, orden => orden.mesa)
  // ordenes: Orden[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
} 