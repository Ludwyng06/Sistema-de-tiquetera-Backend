# Guía de Despliegue - Tiquetera Restaurant App

## Requisitos Previos

### Infraestructura
- Servidor web (Nginx recomendado)
- Node.js v18+ y npm
- PostgreSQL 13+
- Certificado SSL (Let's Encrypt recomendado)

### Dominios y DNS
- Configurar dominio principal: tiquetera-app.com
- Configurar subdominio para API: api.tiquetera-app.com

## Preparación del Entorno

### 1. Configuración de Variables de Entorno

#### Backend (.env)
```bash
# Configuración del servidor
PORT=3000
NODE_ENV=production

# Base de datos
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=your_secure_password
DB_DATABASE=tiquetera_prod

# JWT
JWT_SECRET=your_secure_jwt_secret_key
JWT_EXPIRATION=24h

# VAPID Keys
VAPID_PUBLIC_KEY=your_vapid_public_key
VAPID_PRIVATE_KEY=your_vapid_private_key
VAPID_SUBJECT=mailto:admin@tiquetera-app.com
```

#### Frontend (environment.prod.ts)
```typescript
export const environment = {
  production: true,
  apiUrl: 'https://api.tiquetera-app.com/api',
  // ... otras configuraciones
};
```

### 2. Construcción de la Aplicación

#### Frontend
```bash
cd ../tiquetera-app
npm install
npm run build -- --configuration production
```

#### Backend
```bash
# Desde la raíz del repositorio backend
npm install
npm run build
```

### 3. Configuración de Nginx

```nginx
# Frontend
server {
    listen 443 ssl http2;
    server_name tiquetera-app.com;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    root /var/www/tiquetera-app/frontend;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    # Cache configuration for static assets
    location /assets/ {
        expires 7d;
        add_header Cache-Control "public, no-transform";
    }

    # Service Worker
    location /ngsw.json {
        expires 0;
        add_header Cache-Control "no-cache, no-store, must-revalidate";
    }
}

# Backend API
server {
    listen 443 ssl http2;
    server_name api.tiquetera-app.com;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

### 4. Configuración de PM2

```bash
# Instalar PM2
npm install -g pm2

# Configuración del backend
# Desde la raíz del repositorio backend
pm2 start dist/main.js --name tiquetera-backend

# Guardar configuración
pm2 save

# Configurar inicio automático
pm2 startup
```

## Proceso de Despliegue

1. Preparación
```bash
# Backup de la base de datos
pg_dump tiquetera_prod > backup_$(date +%Y%m%d).sql

# Detener servicios actuales
pm2 stop tiquetera-backend
```

2. Actualización del Frontend
```bash
cd ../tiquetera-app
git pull
npm install
npm run build -- --configuration production
cp -r www/* /var/www/tiquetera-app/frontend/
```

3. Actualización del Backend
```bash
# Desde la raíz del repositorio backend
git pull
npm install
npm run build
pm2 restart tiquetera-backend
```

4. Verificación
- Comprobar logs: `pm2 logs tiquetera-backend`
- Verificar estado del servicio: `pm2 status`
- Probar endpoints de la API
- Verificar funcionalidad PWA
- Comprobar notificaciones push

## Monitoreo y Mantenimiento

### Monitoreo
- Configurar alertas en PM2
- Monitorear logs de Nginx
- Configurar monitoreo de base de datos
- Implementar health checks

### Backups
- Configurar backups automáticos de la base de datos
- Mantener copias de seguridad de archivos de configuración
- Documentar procedimientos de restauración

### Seguridad
- Mantener actualizadas las dependencias
- Realizar auditorías de seguridad periódicas
- Monitorear intentos de acceso no autorizados
- Mantener certificados SSL actualizados

## Rollback

En caso de problemas, seguir estos pasos:

1. Restaurar versión anterior del código
```bash
git checkout <previous_version>
```

2. Restaurar backup de la base de datos
```bash
psql tiquetera_prod < backup_<date>.sql
```

3. Reconstruir y reiniciar servicios
```bash
# Frontend
npm run build -- --configuration production
cp -r www/* /var/www/tiquetera-app/frontend/

# Backend
npm run build
pm2 restart tiquetera-backend
```

## Contactos y Soporte

- Administrador del Sistema: admin@tiquetera-app.com
- Soporte Técnico: support@tiquetera-app.com
- Emergencias: +XX XXX XXX XXXX 