import { IsString, IsOptional, IsEnum } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { UserRole } from '../entities/user.entity';

export class CreateUserDto {
  @ApiProperty({ example: 'jenser', description: 'Nombre de usuario único' })
  @IsString()
  username: string;

  @ApiProperty({ example: '1234', description: 'Contraseña del usuario' })
  @IsString()
  password: string;

  @ApiProperty({ 
    example: 'admin', 
    description: 'Rol del usuario (admin, cajero, mesero, cliente)',
    enum: UserRole,
    default: UserRole.CLIENTE 
  })
  @IsString()
  role: string;

  @ApiProperty({ 
    example: '123456789', 
    description: 'Número de cédula o identificación (solo para clientes)',
    required: false
  })
  @IsString()
  @IsOptional()
  cedula?: string;

  @ApiProperty({ 
    example: '1234', 
    description: 'PIN de 4 dígitos (solo para clientes)',
    required: false
  })
  @IsString()
  @IsOptional()
  pin?: string;

  // Campos internos derivados
  get nombre(): string {
    return this.username;
  }

  get usuario(): string {
    return this.username;
  }

  get contrasena(): string {
    return this.password;
  }

  get rol(): UserRole {
    switch(this.role?.toLowerCase()) {
      case 'admin': 
        return UserRole.ADMIN;
      case 'cajero':
        return UserRole.CAJERO;
      case 'mesero':
        return UserRole.MESERO;
      case 'cliente':
      default:
        return UserRole.CLIENTE;
    }
  }
} 