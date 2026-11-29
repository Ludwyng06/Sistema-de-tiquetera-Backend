import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export interface ProductItem {
  producto_id: string;
  cantidad: number;
  producto?: { id: string; nombre: string; precio: number };
}
export interface ClienteInput {
  cliente_id?: string;
  nombre_cliente_efectivo?: string;
  tipo_comida_id?: number;
  comida_bandeja_id?: number;
  comida_sopa_id?: number;
  tiquetera_id?: string;
  productosAdicionales?: ProductItem[];
  [key: string]: unknown;
}
export interface OrdenInput {
  mesaid?: string;
  meseroid?: string;
  estadoid?: string;
  clientes?: ClienteInput[];
  metodo?: string;
  metodo_pago?: string;
  montoRecibido?: number;
  tiqueteraId?: string;
  tiquetera_id?: string;
  tickets?: number;
  [key: string]: unknown;
}
export interface Consumo {
  tiqueteraId: string;
  tickets: number;
  key: string;
}
export interface OrderSnapshot extends OrdenInput {
  clientes: ClienteInput[];
  consumos: Consumo[];
  mesa?: Record<string, unknown>;
}
@Entity('ordenes')
export class Orden {
  @PrimaryColumn('uuid') id: string;
  @Index() @Column('varchar') estadoSaga: string;
  @Column('uuid', { nullable: true }) pagoId: string | null;
  @Column('boolean', { default: false }) cancelRequested: boolean;
  @Column('integer') totalCentavos: number;
  @Column('jsonb') datos: OrderSnapshot;
  @Column('varchar') requestId: string;
  @CreateDateColumn({ type: 'timestamptz' }) created_at: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updated_at: Date;
}
@Entity('saga_pasos')
@Index(['orden_id', 'paso'], { unique: true })
export class SagaPaso {
  @PrimaryGeneratedColumn() id: number;
  @Column('uuid') orden_id: string;
  @Column('varchar') paso: string;
  @Column('varchar') estado: string;
  @Column('integer') intento: number;
  @Column('text', { nullable: true }) error: string | null;
  @Column('jsonb', { nullable: true }) respuesta: Record<
    string,
    unknown
  > | null;
  @Column('timestamptz') at: Date;
}
@Entity('outbox')
export class Outbox {
  @PrimaryColumn('uuid') id: string;
  @Column('varchar') routingKey: string;
  @Column('jsonb') payload: Record<string, unknown>;
  @Column('varchar') requestId: string;
  @Index() @Column('boolean', { default: false }) enviado: boolean;
  @CreateDateColumn({ type: 'timestamptz' }) created_at: Date;
}
@Entity('cocina_pedidos')
export class CocinaPedido {
  @PrimaryColumn('uuid') id: string;
  @Column('uuid') ordenId: string;
  @Column('jsonb') datos: Record<string, unknown>;
  @Column('varchar') requestId: string;
  @Column('varchar', { default: 'pendiente' }) estado: string;
  @CreateDateColumn({ type: 'timestamptz' }) created_at: Date;
}
@Entity('pedidos')
export class Pedido {
  @PrimaryColumn('uuid') id: string;
  @Column('uuid') orden_id: string;
  @Column('varchar') cliente_id: string;
  @Column('varchar') metodo_pago: string;
  @Column('varchar', { default: 'pendiente' }) estado_pago: string;
  @Column('integer') totalCentavos: number;
  @Column('jsonb') datos: Record<string, unknown>;
  @CreateDateColumn({ type: 'timestamptz' }) created_at: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updated_at: Date;
}
