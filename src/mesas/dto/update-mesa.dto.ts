import { PartialType } from '@nestjs/swagger';
import { CreateMesaDto } from './create-mesa.dto';
import { IsUUID, IsOptional } from 'class-validator';

export class UpdateMesaDto extends PartialType(CreateMesaDto) {
    @IsOptional()
    @IsUUID()
    estado_id?: string;
} 