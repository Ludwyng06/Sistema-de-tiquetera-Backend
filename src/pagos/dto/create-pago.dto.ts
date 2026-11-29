import {
  IsNotEmpty,
  IsUUID,
  IsEnum,
  IsNumber,
  IsOptional,
  Min,
} from 'class-validator';

export class CreatePagoDto {
  @IsUUID()
  @IsNotEmpty()
  pedido_id: string;

  @IsEnum(['tiquetera', 'efectivo'])
  @IsNotEmpty()
  metodo_pago: 'tiquetera' | 'efectivo';

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsNotEmpty()
  @Min(0)
  monto: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsOptional()
  @Min(0)
  monto_efectivo?: number;

  @IsUUID()
  @IsOptional()
  tiquetera_id?: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsOptional()
  @Min(0)
  vuelto?: number;
}
