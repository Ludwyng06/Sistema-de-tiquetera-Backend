import { IsNotEmpty, IsUUID } from 'class-validator';

export class UpdateOrdenEstadoDto {
  @IsUUID()
  @IsNotEmpty()
  estadoid: string;
}
