import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('pagos')
@Index('pago_completado_por_orden', ['ordenId'], {
  unique: true,
  where: "estado = 'COMPLETADO'",
})
export class Pago {
  @PrimaryColumn('uuid') id: string;
  @Column('uuid') ordenId: string;
  @Column('varchar') metodo: string;
  @Column('integer') montoCentavos: number;
  @Column('integer') vueltoCentavos: number;
  @Column('varchar') estado: string;
  @Column('timestamptz') fecha: Date;
  @Column('jsonb') datos: Record<string, unknown>;
}
@Entity('caja_log')
export class CajaLog {
  @PrimaryColumn('integer') seq: number;
  @Column('integer') epoch: number;
  @Column('jsonb') operacion: Operacion;
}
export interface Operacion {
  tipo: 'pago' | 'reembolso' | 'cierre';
  pago?: Pago;
  cierre?: Cierre;
  key: string;
  response: Record<string, unknown>;
}
@Entity('caja_state')
export class CajaState {
  @PrimaryColumn('integer') id: number;
  @Column('integer', { default: 0 }) epoch: number;
}
@Entity('cierres')
export class Cierre {
  @PrimaryColumn('varchar') fecha: string;
  @Column('jsonb') resumen: Record<string, unknown>;
}
