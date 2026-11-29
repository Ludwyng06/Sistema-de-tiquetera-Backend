#!/bin/bash

# Rutas independientes del directorio de ejecución.
BACKEND_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FRONTEND_ROOT="${FRONTEND_ROOT:-$BACKEND_ROOT/../tiquetera-app}"

# Configuración
BACKUP_DIR="/var/backups/tiquetera"
DB_NAME="tiquetera_prod"
DB_USER="postgres"
RETENTION_DAYS=30
LOG_FILE="/var/log/tiquetera/backup.log"

# Crear directorio de backup si no existe
mkdir -p $BACKUP_DIR

# Función para logging
log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" >> $LOG_FILE
    echo "$1"
}

# Crear backup de la base de datos
backup_database() {
    BACKUP_FILE="$BACKUP_DIR/backup_$(date +%Y%m%d_%H%M%S).sql"
    log "Iniciando backup de la base de datos..."
    
    if pg_dump -U $DB_USER $DB_NAME > $BACKUP_FILE; then
        # Comprimir backup
        gzip $BACKUP_FILE
        log "✓ Backup de base de datos completado: ${BACKUP_FILE}.gz"
    else
        log "✗ Error al crear backup de la base de datos"
        exit 1
    fi
}

# Backup de archivos de configuración
backup_config() {
    CONFIG_BACKUP="$BACKUP_DIR/config_$(date +%Y%m%d_%H%M%S).tar.gz"
    log "Iniciando backup de configuración..."
    
    tar -czf $CONFIG_BACKUP \
        /etc/nginx/sites-enabled/tiquetera-app.conf \
        "$BACKEND_ROOT/.env" \
        "$FRONTEND_ROOT/src/environments/environment.prod.ts" \
        2>/dev/null
    
    if [ $? -eq 0 ]; then
        log "✓ Backup de configuración completado: $CONFIG_BACKUP"
    else
        log "✗ Error al crear backup de configuración"
    fi
}

# Limpiar backups antiguos
cleanup_old_backups() {
    log "Limpiando backups antiguos..."
    find $BACKUP_DIR -type f -mtime +$RETENTION_DAYS -exec rm {} \;
    log "✓ Limpieza de backups antiguos completada"
}

# Verificar espacio en disco
check_disk_space() {
    DISK_USAGE=$(df -h $BACKUP_DIR | tail -1 | awk '{print $5}' | sed 's/%//')
    if [ $DISK_USAGE -gt 90 ]; then
        log "⚠️ Advertencia: Espacio en disco bajo ($DISK_USAGE%)"
        # Enviar notificación por correo si está configurado
        # mail -s "Alerta: Espacio en disco bajo" admin@tiquetera-app.com
    fi
}

# Ejecutar proceso de backup
main() {
    log "=== Iniciando proceso de backup ==="
    check_disk_space
    backup_database
    backup_config
    cleanup_old_backups
    log "=== Proceso de backup completado ==="
}

# Ejecutar main y capturar errores
main 2>> $LOG_FILE 
