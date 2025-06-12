import { IsNumber, IsString, IsOptional, IsEnum } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { MesaEstado } from '../entities/mesa.entity';

export class CreateMesaDto {
  @ApiProperty({ 
    example: 1, 
    description: 'Número único de la mesa' 
  })
  @IsNumber()
  numero: number;

  @ApiProperty({ 
    example: 'Mesa VIP', 
    description: 'Nombre de la mesa (opcional)', 
    required: false 
  })
  @IsString()
  @IsOptional()
  nombre?: string;

  @ApiProperty({ 
    example: 'cerrada', 
    description: 'Estado inicial de la mesa',
    enum: MesaEstado,
    default: MesaEstado.CERRADA
  })
  @IsEnum(MesaEstado)
  @IsOptional()
  estado?: MesaEstado;

  @ApiProperty({ 
    example: 100, 
    description: 'Posición X en el mapa visual',
    required: false
  })
  @IsNumber()
  @IsOptional()
  posicion_x?: number;

  @ApiProperty({ 
    example: 200, 
    description: 'Posición Y en el mapa visual',
    required: false
  })
  @IsNumber()
  @IsOptional()
  posicion_y?: number;
} 