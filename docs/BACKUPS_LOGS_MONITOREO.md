# Copias de Seguridad, Logs y Monitoreo - Sistema Tiquetera Restaurant

## Tabla de Contenidos
1. [Copias de Seguridad](#copias-de-seguridad)
2. [Sistema de Logs](#sistema-de-logs)
3. [Monitoreo](#monitoreo)
4. [Recomendaciones](#recomendaciones)

---

## Copias de Seguridad

### Estructura de Backups

El proyecto incluye una estructura preparada para gestionar copias de seguridad:

#### Directorios de Backup

```
backend/
├── backups/          # Directorio principal para backups (actualmente vacío)
├── database/         # Scripts SQL de inicialización
└── tmp/             # Archivos temporales y backups de desarrollo
    ├── tiquetera.entity.ts.bak
    └── tiqueteras.service.ts.bak
```

#### Configuración en .gitignore

El archivo `.gitignore` del backend está configurado para excluir archivos de backup:

```gitignore
# Archivos de respaldo
*.bak
*.old

# Archivos de logs
*.log
logs/
log.txt
```

### Estado Actual

**⚠️ IMPORTANTE**: Actualmente **NO hay scripts automatizados** de backup implementados. El directorio `backups/` existe pero está vacío.

### Implementación Recomendada

#### 1. Backup de Base de Datos PostgreSQL

**Script Manual de Backup** (`infra/scripts/backup-db.sh`):

```bash
#!/bin/bash
# Script de backup de base de datos PostgreSQL

# Variables de configuración
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_NAME="${DB_DATABASE:-tiquetera_prod}"
DB_USER="${DB_USERNAME:-postgres}"
BACKUP_DIR="./backups"
DATE=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="${BACKUP_DIR}/backup_${DB_NAME}_${DATE}.sql"

# Crear directorio de backups si no existe
mkdir -p "$BACKUP_DIR"

# Realizar backup
PGPASSWORD="${DB_PASSWORD}" pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -F c -f "$BACKUP_FILE"

# Comprimir backup
gzip "$BACKUP_FILE"

echo "Backup completado: ${BACKUP_FILE}.gz"
```

**Script de Backup con Node.js** (`infra/scripts/backup-db.js`):

```javascript
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = process.env.DB_PORT || 5432;
const DB_NAME = process.env.DB_DATABASE || 'tiquetera_prod';
const DB_USER = process.env.DB_USERNAME || 'postgres';
const DB_PASSWORD = process.env.DB_PASSWORD || '1234';
const BACKUP_DIR = path.join(__dirname, '../backups');

// Crear directorio si no existe
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

const date = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
const backupFile = path.join(BACKUP_DIR, `backup_${DB_NAME}_${date}.sql`);

const command = `PGPASSWORD=${DB_PASSWORD} pg_dump -h ${DB_HOST} -p ${DB_PORT} -U ${DB_USER} -d ${DB_NAME} -F c -f ${backupFile}`;

exec(command, (error, stdout, stderr) => {
  if (error) {
    console.error(`Error al realizar backup: ${error.message}`);
    return;
  }
  if (stderr) {
    console.error(`Stderr: ${stderr}`);
    return;
  }
  console.log(`Backup completado exitosamente: ${backupFile}`);
});
```

#### 2. Restauración de Backup

**Script de Restauración** (`infra/scripts/restore-db.sh`):

```bash
#!/bin/bash
# Script de restauración de base de datos PostgreSQL

BACKUP_FILE=$1
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_NAME="${DB_DATABASE:-tiquetera_prod}"
DB_USER="${DB_USERNAME:-postgres}"

if [ -z "$BACKUP_FILE" ]; then
  echo "Uso: ./restore-db.sh <archivo_backup.sql.gz>"
  exit 1
fi

# Descomprimir si es necesario
if [[ "$BACKUP_FILE" == *.gz ]]; then
  gunzip -c "$BACKUP_FILE" > "${BACKUP_FILE%.gz}"
  BACKUP_FILE="${BACKUP_FILE%.gz}"
fi

# Restaurar backup
PGPASSWORD="${DB_PASSWORD}" pg_restore -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -c "$BACKUP_FILE"

echo "Restauración completada"
```

#### 3. Backup Automatizado con Cron

**Configuración Cron** (`infra/scripts/setup-backup-cron.sh`):

```bash
#!/bin/bash
# Configurar tarea cron para backups diarios a las 2 AM

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKUP_SCRIPT="$SCRIPT_DIR/backup-db.sh"

# Agregar al crontab
(crontab -l 2>/dev/null; echo "0 2 * * * $BACKUP_SCRIPT >> $SCRIPT_DIR/backup.log 2>&1") | crontab -

echo "Tarea cron configurada para backups diarios a las 2 AM"
```

#### 4. Limpieza de Backups Antiguos

**Script de Limpieza** (`infra/scripts/cleanup-old-backups.sh`):

```bash
#!/bin/bash
# Eliminar backups más antiguos de 30 días

BACKUP_DIR="./backups"
RETENTION_DAYS=30

find "$BACKUP_DIR" -name "backup_*.sql.gz" -type f -mtime +$RETENTION_DAYS -delete

echo "Backups antiguos eliminados (más de $RETENTION_DAYS días)"
```

### Estrategia de Backup Recomendada

1. **Backups Diarios**: Realizar backup completo de la base de datos cada día
2. **Backups Incrementales**: Considerar backups incrementales para bases de datos grandes
3. **Almacenamiento Externo**: Guardar backups en ubicación externa (cloud storage, servidor remoto)
4. **Retención**: Mantener backups por al menos 30 días
5. **Pruebas de Restauración**: Probar restauración periódicamente para asegurar que los backups funcionan

---

## Sistema de Logs

### Backend - Sistema de Logging

#### 1. Logger de NestJS

El backend utiliza el sistema de logging integrado de NestJS (`@nestjs/common`):

**Ubicación**: `backend/src/main.ts`

```typescript
import { Logger } from '@nestjs/common';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  // ...
  logger.log(`Aplicación iniciada en el puerto ${port}`);
  logger.log(`Documentación de la API disponible en: ...`);
}
```

#### 2. Logging por Servicio

Cada servicio implementa su propio logger:

**Ejemplo - AuthService** (`backend/src/auth/auth.service.ts`):

```typescript
import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  async login(loginDto: LoginDto) {
    this.logger.log(`Intentando login para usuario: ${loginDto.username}`);
    // ...
    this.logger.error('Usuario no encontrado');
    // ...
    this.logger.log('Login exitoso');
  }
}
```

**Servicios con Logger Implementado**:
- ✅ `AuthService` - Logs de autenticación
- ✅ `AuthController` - Logs de endpoints de auth
- ✅ `UsersService` - Logs de operaciones de usuarios
- ✅ `OrdenesService` - Logs de operaciones de órdenes
- ✅ `CacheService` - Logs de operaciones de caché
- ✅ `RolesGuard` - Logs de verificación de roles

#### 3. Morgan - HTTP Request Logger

**Configuración**: `backend/src/main.ts`

```typescript
import morgan from 'morgan';

// Logger de solicitudes HTTP para monitoreo
app.use(morgan('combined'));
```

**Formato 'combined'** incluye:
- IP del cliente
- Fecha y hora
- Método HTTP
- URL solicitada
- Código de estado HTTP
- Tamaño de respuesta
- Referer
- User-Agent

**Ejemplo de log generado**:
```
::1 - - [15/Jan/2024:10:30:45 +0000] "POST /api/auth/login HTTP/1.1" 201 245 "-" "Mozilla/5.0..."
```

#### 4. TypeORM Logging

**Configuración**: `backend/src/config/database.config.ts`

```typescript
export const databaseConfig: TypeOrmModuleOptions = {
  // ...
  logging: process.env.NODE_ENV !== 'production'
};
```

**Logs de TypeORM incluyen**:
- Consultas SQL ejecutadas
- Parámetros de consultas
- Tiempo de ejecución
- Errores de base de datos

**⚠️ NOTA**: Los logs de TypeORM están **deshabilitados en producción** para mejorar el rendimiento.

#### 5. Niveles de Log

El sistema de NestJS soporta múltiples niveles:

- **`logger.log()`**: Información general
- **`logger.error()`**: Errores críticos
- **`logger.warn()`**: Advertencias
- **`logger.debug()`**: Información de depuración
- **`logger.verbose()`**: Información detallada

#### 6. Logs de Desarrollo

**Console.log en Desarrollo**:

Algunos servicios utilizan `console.log` para debugging durante desarrollo:

- `backend/src/ordenes/ordenes.service.ts` - Logs de cálculo de totales
- `backend/src/tiqueteras/tiqueteras.service.ts` - Logs de búsqueda de tiqueteras
- `backend/src/comidas/comidas.service.ts` - Logs de creación de comidas

**⚠️ RECOMENDACIÓN**: Reemplazar `console.log` con `Logger` para producción.

### Frontend - Sistema de Logging

#### 1. Console Logging

El frontend utiliza extensivamente `console.log`, `console.error`, y `console.warn`:

**Ubicaciones principales**:
- `tiquetera-app/src/app/services/auth.service.ts` - Logs de autenticación
- `tiquetera-app/src/app/cajero/reporte-diario/` - Logs de reportes
- `tiquetera-app/src/app/admin/reportes/` - Logs de reportes administrativos
- `tiquetera-app/src/app/cliente/historial-tickets/` - Logs de historial

**Ejemplo**:
```typescript
console.log('🔄 Vista iniciada - Fecha actual:', this.currentDate);
console.error('Error al cargar ventas de tiqueteras:', error);
console.warn('No se encontraron tiqueteras creadas en esta fecha');
```

#### 2. Error Interceptor

**Ubicación**: `tiquetera-app/src/app/interceptors/error.interceptor.ts`

El `ErrorInterceptor` maneja centralizadamente los errores HTTP:

```typescript
@Injectable()
export class ErrorInterceptor implements HttpInterceptor {
  private handleError(error: HttpErrorResponse): Observable<never> {
    let errorMessage = 'Ocurrió un error en la comunicación con el servidor';
    
    if (error.status === 401) {
      errorMessage = 'Su sesión ha expirado. Por favor inicie sesión nuevamente';
      this.authService.logout();
    } else if (error.status === 403) {
      errorMessage = 'No tiene permisos para realizar esta acción';
    }
    
    this.showErrorMessage(errorMessage);
    return throwError(() => error);
  }
}
```

**Funcionalidades**:
- Captura todos los errores HTTP
- Muestra mensajes de error amigables al usuario
- Maneja automáticamente expiración de sesión
- Registra errores para debugging

#### 3. Manejo de Errores en Servicios

**AuthService** (`tiquetera-app/src/app/services/auth.service.ts`):

```typescript
catchError(async (error: HttpErrorResponse) => {
  console.error('Error en login:', error);
  console.error('Status:', error.status);
  console.error('Message:', error.message);
  console.error('Error body:', error.error);
  
  // Mostrar toast con mensaje de error
  const toast = await this.toastCtrl.create({
    message: errorMessage,
    duration: 3000,
    position: 'bottom',
    color: 'danger'
  });
  toast.present();
})
```

### Configuración de Logs

#### Variables de Entorno

**Backend** (`.env`):

```env
# Nivel de logging
LOG_LEVEL=debug  # debug, info, warn, error

# Logging de base de datos
NODE_ENV=development  # development | production
```

#### Archivos de Log

**Estructura recomendada**:

```
backend/
├── logs/
│   ├── app.log           # Logs generales de la aplicación
│   ├── error.log          # Solo errores
│   ├── access.log         # Logs de acceso HTTP (Morgan)
│   └── database.log       # Logs de TypeORM
```

#### Implementación de File Logging

**Configuración con Winston** (recomendado):

```typescript
// backend/src/config/winston.config.ts
import { WinstonModule } from 'nest-winston';
import * as winston from 'winston';

export const winstonConfig = WinstonModule.createLogger({
  transports: [
    new winston.transports.File({
      filename: 'logs/error.log',
      level: 'error',
    }),
    new winston.transports.File({
      filename: 'logs/app.log',
    }),
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.colorize(),
        winston.format.simple()
      ),
    }),
  ],
});
```

---

## Monitoreo

### Backend - Monitoreo

#### 1. Morgan - Monitoreo de Solicitudes HTTP

**Configuración**: `backend/src/main.ts`

```typescript
app.use(morgan('combined'));
```

**Información monitoreada**:
- Todas las solicitudes HTTP entrantes
- Métodos HTTP (GET, POST, PUT, DELETE, etc.)
- URLs solicitadas
- Códigos de estado de respuesta
- Tiempo de respuesta
- Tamaño de respuesta
- IP del cliente
- User-Agent

**Formato de salida**:
```
::1 - - [15/Jan/2024:10:30:45 +0000] "POST /api/auth/login HTTP/1.1" 201 245 "-" "Mozilla/5.0..."
```

#### 2. Logger de NestJS - Monitoreo de Operaciones

**Operaciones monitoreadas**:

**Autenticación**:
- Intentos de login (exitosos y fallidos)
- Login con PIN
- Validación de tokens JWT

**Usuarios**:
- Creación de usuarios
- Búsquedas de usuarios
- Actualizaciones de usuarios

**Órdenes**:
- Creación de órdenes
- Cálculo de totales
- Actualización de estados
- Descuento de tickets de tiqueteras

**Tiqueteras**:
- Creación de tiqueteras
- Búsquedas por fecha/cliente
- Cargas y consumos
- Validaciones

#### 3. Cache Service - Monitoreo de Caché

**Ubicación**: `backend/src/common/services/cache.service.ts`

```typescript
async getOrSet<T>(key: string, fetchFn: () => Promise<T>, ttl?: number): Promise<T> {
  const cachedData = await this.cacheManager.get<T>(key);
  
  if (cachedData) {
    this.logger.debug(`Cache hit: ${key}`);
    return cachedData;
  }
  
  this.logger.debug(`Cache miss: ${key}`);
  // ...
}
```

**Métricas monitoreadas**:
- Cache hits (datos encontrados en caché)
- Cache misses (datos no encontrados)
- Errores de caché
- Invalidación de caché

#### 4. Swagger - Monitoreo de API

**Documentación y Monitoreo**: Disponible en:
- `http://localhost:3000/api/docs`
- `http://localhost:3000/api`
- `http://localhost:3000/docs`

**Funcionalidades**:
- Documentación interactiva de todas las APIs
- Prueba de endpoints en tiempo real
- Esquemas de request/response
- Autenticación Bearer Token

**Archivo de especificación**: `backend/swagger-spec.json`
- Generado automáticamente al iniciar la aplicación
- Útil para herramientas externas de monitoreo

#### 5. TypeORM - Monitoreo de Base de Datos

**Logging de consultas** (solo en desarrollo):

```typescript
logging: process.env.NODE_ENV !== 'production'
```

**Información monitoreada**:
- Consultas SQL ejecutadas
- Parámetros de consultas
- Tiempo de ejecución
- Errores de base de datos

### Frontend - Monitoreo

#### 1. Error Interceptor - Monitoreo de Errores

**Ubicación**: `tiquetera-app/src/app/interceptors/error.interceptor.ts`

**Errores monitoreados**:
- Errores de conexión (status 0)
- Errores de autenticación (401)
- Errores de autorización (403)
- Errores del servidor (500+)
- Errores de validación

**Acciones automáticas**:
- Cierre de sesión en caso de token expirado
- Mostrar mensajes de error al usuario
- Registro de errores en consola

#### 2. Auth Interceptor - Monitoreo de Autenticación

**Ubicación**: `tiquetera-app/src/app/interceptors/auth.interceptor.ts`

**Funcionalidades**:
- Agrega token JWT a todas las solicitudes
- Monitorea estado de autenticación
- Maneja tokens expirados

#### 3. Console Logging - Monitoreo de Desarrollo

**Áreas monitoreadas**:
- Carga de datos (tiqueteras, órdenes, productos)
- Cálculos de reportes
- Operaciones de usuario
- Errores de servicios

**Ejemplo**:
```typescript
console.log('🔄 Vista iniciada - Fecha actual:', this.currentDate);
console.log('💰 Tiquetera creada:', tiquetera.cliente?.nombre);
console.error('Error al cargar ventas de tiqueteras:', error);
```

### Métricas Recomendadas para Monitoreo

#### 1. Métricas de Aplicación

- **Tiempo de respuesta**: Promedio de tiempo de respuesta de endpoints
- **Tasa de error**: Porcentaje de solicitudes que resultan en error
- **Throughput**: Número de solicitudes por segundo
- **Uptime**: Tiempo de disponibilidad del servicio

#### 2. Métricas de Base de Datos

- **Tiempo de consulta**: Tiempo promedio de ejecución de consultas
- **Conexiones activas**: Número de conexiones a la base de datos
- **Tamaño de base de datos**: Crecimiento de la base de datos
- **Índices utilizados**: Eficiencia de índices

#### 3. Métricas de Seguridad

- **Intentos de login fallidos**: Detección de posibles ataques
- **Tokens expirados**: Monitoreo de sesiones
- **Accesos no autorizados**: Intentos de acceso sin permisos

#### 4. Métricas de Negocio

- **Órdenes creadas**: Número de órdenes por día/hora
- **Tiqueteras vendidas**: Ventas de tiqueteras
- **Pagos procesados**: Transacciones exitosas
- **Usuarios activos**: Número de usuarios conectados

### Herramientas de Monitoreo Recomendadas

#### 1. APM (Application Performance Monitoring)

**Opciones**:
- **New Relic**: Monitoreo completo de aplicaciones
- **Datadog**: Monitoreo y análisis de logs
- **Sentry**: Monitoreo de errores en tiempo real
- **Prometheus + Grafana**: Monitoreo open-source

#### 2. Logging Centralizado

**Opciones**:
- **ELK Stack** (Elasticsearch, Logstash, Kibana)
- **Loki + Grafana**: Alternativa ligera a ELK
- **CloudWatch** (AWS)
- **Google Cloud Logging**

#### 3. Monitoreo de Base de Datos

**Opciones**:
- **pgAdmin**: Administración y monitoreo de PostgreSQL
- **pg_stat_statements**: Extensión de PostgreSQL para estadísticas
- **DataDog Database Monitoring**
- **New Relic Database Monitoring**

---

## Recomendaciones

### Copias de Seguridad

1. **✅ Implementar backups automatizados**
   - Configurar cron jobs para backups diarios
   - Implementar scripts de backup y restauración
   - Probar restauración periódicamente

2. **✅ Almacenamiento externo**
   - Guardar backups en ubicación remota
   - Considerar cloud storage (AWS S3, Google Cloud Storage)
   - Implementar rotación de backups

3. **✅ Documentación de procedimientos**
   - Documentar proceso de backup
   - Documentar proceso de restauración
   - Mantener registro de backups realizados

### Logs

1. **✅ Implementar logging estructurado**
   - Usar formato JSON para logs
   - Implementar niveles de log apropiados
   - Configurar rotación de archivos de log

2. **✅ Reemplazar console.log**
   - Reemplazar `console.log` con `Logger` en backend
   - Implementar servicio de logging en frontend
   - Configurar niveles de log según entorno

3. **✅ Centralización de logs**
   - Implementar sistema de logging centralizado
   - Configurar agregación de logs
   - Implementar búsqueda y análisis de logs

### Monitoreo

1. **✅ Implementar métricas**
   - Configurar métricas de aplicación
   - Implementar dashboards de monitoreo
   - Configurar alertas para métricas críticas

2. **✅ Monitoreo de salud**
   - Implementar health checks
   - Configurar alertas de disponibilidad
   - Monitorear recursos del servidor (CPU, memoria, disco)

3. **✅ Monitoreo de seguridad**
   - Implementar detección de anomalías
   - Configurar alertas de seguridad
   - Monitorear intentos de acceso no autorizados

### Mejores Prácticas

1. **Logs en Producción**:
   - Deshabilitar logs de desarrollo (`console.log`)
   - Usar niveles de log apropiados (info, warn, error)
   - No registrar información sensible (contraseñas, tokens)

2. **Backups**:
   - Realizar backups antes de cambios importantes
   - Verificar integridad de backups regularmente
   - Mantener múltiples copias de backups

3. **Monitoreo**:
   - Configurar alertas proactivas
   - Revisar métricas regularmente
   - Documentar procedimientos de respuesta a incidentes

---

## Conclusión

El sistema Tiquetera Restaurant tiene una base sólida para logs y monitoreo, pero requiere implementación de backups automatizados y mejoras en el sistema de logging. Las recomendaciones proporcionadas ayudarán a crear un sistema robusto de copias de seguridad, logs y monitoreo para producción.

