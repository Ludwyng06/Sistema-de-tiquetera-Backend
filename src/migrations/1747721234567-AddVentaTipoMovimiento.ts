import { MigrationInterface, QueryRunner } from "typeorm";

export class AddVentaTipoMovimiento1747721234567 implements MigrationInterface {
    name = 'AddVentaTipoMovimiento1747721234567';

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Agregar el nuevo valor 'venta' al enum tipo_movimiento
        await queryRunner.query(`
            ALTER TYPE tipo_movimiento ADD VALUE 'venta';
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // Para revertir, necesitaríamos recrear el enum sin 'venta'
        // Esto es más complejo y requiere actualizar todas las tablas que lo usan
        await queryRunner.query(`
            -- Crear un nuevo tipo temporal sin 'venta'
            CREATE TYPE tipo_movimiento_temp AS ENUM ('carga', 'consumo', 'ajuste');
            
            -- Actualizar la tabla para usar el tipo temporal
            ALTER TABLE movimientos_tiquetera 
            ALTER COLUMN tipo TYPE tipo_movimiento_temp 
            USING tipo::text::tipo_movimiento_temp;
            
            -- Eliminar el tipo original
            DROP TYPE tipo_movimiento;
            
            -- Renombrar el tipo temporal al nombre original
            ALTER TYPE tipo_movimiento_temp RENAME TO tipo_movimiento;
        `);
    }
} 