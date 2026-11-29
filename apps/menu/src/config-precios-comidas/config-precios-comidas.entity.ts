import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

@Entity('config_precios_comidas')
export class ConfigPreciosComidas {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'numeric', precision: 10, scale: 2 })
  precio_completo: number;

  @Column({ type: 'numeric', precision: 5, scale: 2, default: 60.0 })
  porcentaje_bandeja: number;

  @Column({ type: 'numeric', precision: 5, scale: 2, default: 40.0 })
  porcentaje_sopa: number;

  @CreateDateColumn({ type: 'timestamp', name: 'actualizado_en' })
  actualizado_en: Date;
}
