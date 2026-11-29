import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
export class MovimientoDto {
  @IsOptional() @IsInt() @Min(1) @Max(2147483647) tickets?: number;
  @IsOptional() @IsInt() @Min(1) @Max(2147483647) monto?: number;
  @IsOptional() @IsString() ordenId?: string;
  @IsOptional() @IsString() pedido_id?: string;
  @IsOptional() @IsUUID() movimientoOrigenId?: string;
  @IsOptional() @IsString() usuario_id?: string;
  @IsOptional() @IsString() descripcion?: string;
}
