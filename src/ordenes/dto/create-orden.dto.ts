import {
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
  IsInt,
  Min,
  ArrayNotEmpty,
} from 'class-validator';
import { Type } from 'class-transformer';

class ProductoAdicionalDto {
  @IsUUID()
  @IsNotEmpty()
  producto_id: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  cantidad?: number;
}

class ClienteOrdenDto {
  @IsUUID()
  @IsOptional()
  cliente_id?: string; // UUID del usuario si es cliente con tiquetera

  @IsString()
  @IsOptional()
  nombre_cliente_efectivo?: string; // Nombre si es cliente en efectivo

  @IsNumber()
  @IsNotEmpty()
  tipo_comida_id: number;

  @IsNumber()
  @IsOptional()
  comida_bandeja_id?: number;

  @IsNumber()
  @IsOptional()
  comida_sopa_id?: number;

  @IsNumber()
  @IsOptional()
  precio_bandeja?: number;

  @IsNumber()
  @IsOptional()
  precio_sopa?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductoAdicionalDto)
  productosAdicionales: ProductoAdicionalDto[];
}

export class CreateOrdenDto {
  @IsUUID()
  @IsNotEmpty()
  mesaid: string;

  @IsUUID()
  @IsNotEmpty()
  meseroid: string;

  @IsUUID()
  @IsNotEmpty()
  estadoid: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ClienteOrdenDto)
  @ArrayNotEmpty()
  clientes: ClienteOrdenDto[];
}
