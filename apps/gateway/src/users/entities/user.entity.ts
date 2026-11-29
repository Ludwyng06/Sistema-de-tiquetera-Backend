import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum UserRole {
  ADMIN = 'admin',
  CAJERO = 'cajero',
  MESERO = 'mesero',
  CLIENTE = 'cliente',
}

// db_auth owns users only: cross-service references remain UUIDs in their databases.
@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() nombre: string;
  @Column({ unique: true, nullable: true }) cedula: string;
  @Column({ unique: true, nullable: true }) usuario: string;
  @Column({ nullable: true }) pin: string;
  @Column() contrasena: string;
  @Column({ type: 'enum', enum: UserRole, enumName: 'user_role' })
  rol: UserRole;
  @Column({ default: true }) activo: boolean;
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;
  get username() {
    return this.usuario;
  }
  get password() {
    return this.contrasena;
  }
  get role() {
    return this.rol;
  }
  toJSON() {
    const { contrasena: _contrasena, ...user } = this;
    return user;
  }
}
