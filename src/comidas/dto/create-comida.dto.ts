import { IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';

export class CreateComidaDto {
  @IsNotEmpty()
  nombre: string;

  @IsOptional()
  @IsString()
  descripcion?: string;

  @IsNumber()
  precio: number;

  @IsNumber()
  tipo_comida_id: number;
} 