import {
  IsString,
  IsNumber,
  IsEnum,
  IsOptional,
  IsArray,
  ValidateNested,
  IsUUID,
  IsInt,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum MetodoPagoType {
  TIQUETERA = 'tiquetera',
  EFECTIVO = 'efectivo',
}

export class CreatePedidoProductoDto {
  @IsUUID()
  productoId: string;

  @IsInt()
  @Min(1)
  cantidad: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  precioUnitario: number;

  @IsString()
  @IsOptional()
  observaciones?: string;
}

export class CreatePedidoDto {
  @IsUUID()
  ordenId: string;

  @IsUUID()
  clienteId: string;

  @IsEnum(MetodoPagoType)
  metodoPago: 'tiquetera' | 'efectivo';

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  total: number;

  @IsString()
  @IsOptional()
  observaciones?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePedidoProductoDto)
  productos: CreatePedidoProductoDto[];
}
