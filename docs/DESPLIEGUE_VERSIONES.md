# Despliegue, Requisitos y Control de Versiones - Sistema Tiquetera Restaurant

## Tabla de Contenidos
1. [Despliegue con Contenedores](#despliegue-con-contenedores)
2. [Requisitos del Sistema](#requisitos-del-sistema)
3. [Control de Versiones](#control-de-versiones)
4. [Procedimientos de Despliegue](#procedimientos-de-despliegue)

---

## Despliegue con Contenedores

### Docker - Backend

#### Dockerfile del Backend

**Ubicación**: `Dockerfile`

```dockerfile
FROM node:18-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .
RUN npm run build

FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --production

COPY --from=builder /app/dist ./dist

EXPOSE 3000

CMD ["npm", "run", "start:prod"]
```

**Características**:
- **Multi-stage build**: Optimiza el tamaño de la imagen final
- **Base Alpine**: Imagen ligera basada en Alpine Linux
- **Node.js 18**: Versión específica de Node.js
- **Producción**: Solo instala dependencias de producción en la imagen final
- **Puerto 3000**: Expone el puerto por defecto de la API

#### .dockerignore

**Ubicación**: `.dockerignore`

```
node_modules
npm-debug.log
dist
.git
.env
*.env
.gitignore
README.md
.vscode
```

**Propósito**: Excluye archivos innecesarios del contexto de Docker para acelerar el build.

#### Construcción de la Imagen

**Comando básico**:
```bash
cd backend
docker build -t tiquetera-backend:latest .
```

**Con etiqueta de versión**:
```bash
docker build -t tiquetera-backend:1.0.0 -t tiquetera-backend:latest .
```

#### Ejecución del Contenedor

**Ejecución básica**:
```bash
docker run -d \
  --name tiquetera-backend \
  -p 3000:3000 \
  -e DB_HOST=postgres \
  -e DB_PORT=5432 \
  -e DB_USERNAME=postgres \
  -e DB_PASSWORD=tu_password \
  -e DB_DATABASE=tiquetera_prod \
  -e JWT_SECRET=tu_secret_key \
  tiquetera-backend:latest
```

**Con archivo de variables de entorno**:
```bash
docker run -d \
  --name tiquetera-backend \
  -p 3000:3000 \
  --env-file .env.production \
  tiquetera-backend:latest
```

### Docker Compose - Stack Completo

#### docker-compose.yml Recomendado

**Crear archivo**: `docker-compose.yml` en la raíz del proyecto

```yaml
version: '3.8'

services:
  # Base de datos PostgreSQL
  postgres:
    image: postgres:15-alpine
    container_name: tiquetera-postgres
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: ${DB_PASSWORD:-postgres123}
      POSTGRES_DB: ${DB_DATABASE:-tiquetera_prod}
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data
      - ./backend/database/init.sql:/docker-entrypoint-initdb.d/init.sql
    networks:
      - tiquetera-network
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 10s
      timeout: 5s
      retries: 5

  # Backend API
  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile
    container_name: tiquetera-backend
    environment:
      NODE_ENV: production
      PORT: 3000
      DB_HOST: postgres
      DB_PORT: 5432
      DB_USERNAME: postgres
      DB_PASSWORD: ${DB_PASSWORD:-postgres123}
      DB_DATABASE: ${DB_DATABASE:-tiquetera_prod}
      JWT_SECRET: ${JWT_SECRET:-change_this_secret_in_production}
    ports:
      - "3000:3000"
    depends_on:
      postgres:
        condition: service_healthy
    networks:
      - tiquetera-network
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "wget", "--quiet", "--tries=1", "--spider", "http://localhost:3000/api"]
      interval: 30s
      timeout: 10s
      retries: 3

  # Frontend (Nginx)
  frontend:
    build:
      context: ./tiquetera-app
      dockerfile: Dockerfile
    container_name: tiquetera-frontend
    ports:
      - "80:80"
      - "443:443"
    depends_on:
      - backend
    networks:
      - tiquetera-network
    restart: unless-stopped

volumes:
  postgres_data:

networks:
  tiquetera-network:
    driver: bridge
```

#### Dockerfile para Frontend

**Crear archivo**: `tiquetera-app/Dockerfile`

```dockerfile
# Etapa de construcción
FROM node:18-alpine AS builder

WORKDIR /app

# Copiar archivos de dependencias
COPY package*.json ./
RUN npm ci

# Copiar código fuente
COPY . .

# Construir aplicación para producción
RUN npm run build -- --configuration=production

# Etapa de producción con Nginx
FROM nginx:alpine

# Copiar archivos construidos
COPY --from=builder /app/www /usr/share/nginx/html

# Copiar configuración de Nginx
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Exponer puerto 80
EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
```

#### Configuración Nginx

**Crear archivo**: `tiquetera-app/nginx.conf`

```nginx
server {
    listen 80;
    server_name localhost;
    root /usr/share/nginx/html;
    index index.html;

    # Compresión gzip
    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_types text/plain text/css text/xml text/javascript application/x-javascript application/xml+rss application/json;

    # Configuración para SPA
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Cache para assets estáticos
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Proxy para API
    location /api {
        proxy_pass http://backend:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Comandos Docker Compose

#### Iniciar servicios
```bash
docker-compose up -d
```

#### Ver logs
```bash
# Todos los servicios
docker-compose logs -f

# Servicio específico
docker-compose logs -f backend
docker-compose logs -f postgres
```

#### Detener servicios
```bash
docker-compose down
```

#### Detener y eliminar volúmenes
```bash
docker-compose down -v
```

#### Reconstruir imágenes
```bash
docker-compose build --no-cache
docker-compose up -d
```

#### Escalar servicios
```bash
docker-compose up -d --scale backend=3
```

### Optimizaciones de Docker

#### 1. Multi-stage Build
Ya implementado en el Dockerfile del backend para reducir tamaño de imagen.

#### 2. Layer Caching
Ordenar COPY y RUN para maximizar el uso de caché:
```dockerfile
# Primero copiar package.json
COPY package*.json ./
RUN npm install

# Luego copiar código fuente
COPY . .
RUN npm run build
```

#### 3. .dockerignore
Ya configurado para excluir archivos innecesarios.

#### 4. Health Checks
Implementados en docker-compose.yml para verificar salud de servicios.

### Despliegue en Producción

#### Variables de Entorno

**Archivo**: `.env.production`

```env
# Base de datos
DB_HOST=postgres
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=password_seguro_aqui
DB_DATABASE=tiquetera_prod

# JWT
JWT_SECRET=secret_key_muy_segura_aqui_cambiar_en_produccion

# Aplicación
NODE_ENV=production
PORT=3000

# CORS (ajustar según dominio)
CORS_ORIGIN=https://tiquetera-app.com
```

#### Script de Despliegue

**Crear archivo**: `deploy.sh`

```bash
#!/bin/bash

set -e

echo "🚀 Iniciando despliegue de Tiquetera Restaurant..."

# Verificar que Docker está instalado
if ! command -v docker &> /dev/null; then
    echo "❌ Docker no está instalado"
    exit 1
fi

# Verificar que Docker Compose está instalado
if ! command -v docker-compose &> /dev/null; then
    echo "❌ Docker Compose no está instalado"
    exit 1
fi

# Construir imágenes
echo "📦 Construyendo imágenes..."
docker-compose build --no-cache

# Detener contenedores existentes
echo "🛑 Deteniendo contenedores existentes..."
docker-compose down

# Iniciar servicios
echo "▶️  Iniciando servicios..."
docker-compose up -d

# Esperar a que los servicios estén listos
echo "⏳ Esperando a que los servicios estén listos..."
sleep 10

# Verificar salud de servicios
echo "🏥 Verificando salud de servicios..."
docker-compose ps

echo "✅ Despliegue completado!"
echo "📝 Ver logs con: docker-compose logs -f"
```

**Hacer ejecutable**:
```bash
chmod +x deploy.sh
```

---

## Requisitos del Sistema

### Backend

#### Versiones Requeridas

| Componente | Versión Mínima | Versión Recomendada | Versión Actual |
|------------|----------------|---------------------|----------------|
| Node.js | 18.x | 18.x LTS | 18-alpine |
| npm | 8.x | 9.x | Incluido con Node |
| TypeScript | 5.0 | 5.1.3 | 5.1.3 |
| PostgreSQL | 12.x | 15.x | 15-alpine |

#### Dependencias Principales

**Framework y Core**:
- `@nestjs/common`: ^10.0.0
- `@nestjs/core`: ^10.0.0
- `@nestjs/platform-express`: ^10.0.0
- `@nestjs/config`: ^3.3.0

**Base de Datos**:
- `@nestjs/typeorm`: ^10.0.2
- `typeorm`: ^0.3.24
- `pg`: ^8.16.0

**Autenticación**:
- `@nestjs/jwt`: ^10.2.0
- `@nestjs/passport`: ^10.0.3
- `passport-jwt`: ^4.0.1
- `bcrypt`: ^5.1.1

**Documentación**:
- `@nestjs/swagger`: ^7.4.2
- `swagger-ui-express`: ^5.0.1

**Seguridad**:
- `helmet`: ^8.1.0
- `compression`: ^1.8.0
- `morgan`: ^1.10.0

**Caché**:
- `@nestjs/cache-manager`: ^3.0.1
- `cache-manager`: ^6.4.3

#### Requisitos de Sistema

**Mínimos**:
- CPU: 1 core
- RAM: 512 MB
- Disco: 1 GB

**Recomendados**:
- CPU: 2+ cores
- RAM: 2 GB
- Disco: 10 GB SSD

**Producción**:
- CPU: 4+ cores
- RAM: 4 GB
- Disco: 50 GB SSD
- Red: 100 Mbps

#### Variables de Entorno Requeridas

```env
# Base de datos (Requeridas)
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=password
DB_DATABASE=tiquetera_prod

# JWT (Requerida)
JWT_SECRET=secret_key_segura

# Aplicación (Opcionales)
NODE_ENV=production
PORT=3000
```

### Frontend

#### Versiones Requeridas

| Componente | Versión Mínima | Versión Recomendada | Versión Actual |
|------------|----------------|---------------------|----------------|
| Node.js | 18.x | 18.x LTS | 18.x |
| npm | 8.x | 9.x | Incluido con Node |
| Angular | 19.0 | 19.0 | 19.0.0 |
| Ionic | 8.0 | 8.0 | 8.0.0 |
| TypeScript | 5.0 | 5.6 | 5.6.3 |
| Capacitor | 7.0 | 7.2 | 7.2.0 |

#### Dependencias Principales

**Framework**:
- `@angular/core`: ^19.0.0
- `@angular/common`: ^19.0.0
- `@angular/router`: ^19.0.0
- `@angular/forms`: ^19.0.0

**UI Framework**:
- `@ionic/angular`: ^8.0.0
- `ionicons`: ^7.0.0

**Capacitor**:
- `@capacitor/core`: 7.2.0
- `@capacitor/app`: 7.0.1
- `@capacitor/preferences`: ^7.0.1
- `@capacitor/status-bar`: 7.0.1

**Almacenamiento**:
- `@ionic/storage-angular`: ^4.0.0

**RxJS**:
- `rxjs`: ~7.8.0

#### Requisitos de Sistema

**Desarrollo**:
- CPU: 2+ cores
- RAM: 4 GB
- Disco: 5 GB
- Navegador: Chrome, Firefox, Edge (últimas versiones)

**Producción (Navegadores Soportados)**:
- Chrome: Últimas 2 versiones
- Firefox: Últimas 2 versiones
- Safari: Últimas 2 versiones
- Edge: Últimas 2 versiones
- Mobile: iOS 12+, Android 8+

#### Configuración de Entornos

**Desarrollo** (`environment.ts`):
```typescript
export const environment = {
  production: false,
  apiUrl: 'http://localhost:3000/api',
  appName: 'Tiquetera App',
  version: '1.0.0'
};
```

**Producción** (`environment.prod.ts`):
```typescript
export const environment = {
  production: true,
  apiUrl: 'https://api.tiquetera-app.com/api',
  appName: 'Tiquetera App',
  version: '1.0.0'
};
```

### Base de Datos

#### PostgreSQL

**Versión**: 15.x (recomendado) o 12.x (mínimo)

**Extensiones Requeridas**:
- `uuid-ossp`: Para generación de UUIDs

**Configuración Recomendada**:
```sql
-- Configuración de conexiones
max_connections = 100
shared_buffers = 256MB
effective_cache_size = 1GB
maintenance_work_mem = 64MB
checkpoint_completion_target = 0.9
wal_buffers = 16MB
default_statistics_target = 100
random_page_cost = 1.1
effective_io_concurrency = 200
work_mem = 4MB
min_wal_size = 1GB
max_wal_size = 4GB
```

**Espacio en Disco**:
- Mínimo: 1 GB
- Recomendado: 10 GB
- Producción: 50+ GB (según volumen de datos)

### Infraestructura

#### Servidor

**Sistema Operativo**:
- Linux: Ubuntu 20.04+ / Debian 11+ / CentOS 8+
- Docker: 20.10+
- Docker Compose: 2.0+

**Red**:
- Puerto 3000: Backend API
- Puerto 80/443: Frontend (HTTP/HTTPS)
- Puerto 5432: PostgreSQL (solo interno)

**Firewall**:
- Abrir: 80, 443, 3000 (si es necesario)
- Cerrar: 5432 (solo acceso interno)

#### SSL/TLS

**Certificados**:
- Let's Encrypt (gratuito)
- Certificados comerciales

**Configuración Nginx con SSL**:
```nginx
server {
    listen 443 ssl http2;
    server_name tiquetera-app.com;

    ssl_certificate /etc/ssl/certs/tiquetera-app.crt;
    ssl_certificate_key /etc/ssl/private/tiquetera-app.key;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    # ... resto de configuración
}
```

---

## Control de Versiones

### Estructura de Repositorios

#### Repositorios Separados

El proyecto utiliza dos repositorios Git separados:

1. **Backend**: `tiquetera_digital_backend`
2. **Frontend**: `tiquetera_digital_frontend`

#### Estructura de Directorios Git

```
Tiquetera-restaurant-app/
├── backend/              # Repositorio Git independiente
│   ├── .git/
│   ├── src/
│   ├── package.json
│   ├── Dockerfile
│   └── ...
└── tiquetera-app/        # Repositorio Git independiente
    ├── .git/
    ├── src/
    ├── package.json
    └── ...
```

### Archivos .gitignore

#### Backend (.gitignore)

**Ubicación**: `backend/.gitignore`

```
# Dependencias
/node_modules
/npm-debug.log
/yarn-error.log

# Salidas de compilación
/dist
/tmp
/out
/coverage

# Archivos de entorno
.env
*.env

# Archivos de bases de datos temporales o de pruebas
*.sqlite
*.sqlite3
*.db

# Archivos del sistema y del editor
.DS_Store
Thumbs.db
.idea/
.vscode/
*.swp
*.swo

# Archivos de logs
*.log
logs/
log.txt

# Archivos de respaldo
*.bak
*.old

# Otros
test-report.xml
```

#### Frontend (.gitignore)

**Ubicación**: `tiquetera-app/.gitignore`

```
# Archivos temporales
*~
*.sw[mnpcod]
.tmp
*.tmp
*.tmp.*
UserInterfaceState.xcuserstate
$RECYCLE.BIN/

# Logs
*.log
log.txt

# Build outputs
/.sourcemaps
/.versions
/coverage

# Ionic
/.ionic
/www
/platforms
/plugins

# Compiled output
/dist
/tmp
/out-tsc
/bazel-out

# Node
/node_modules
npm-debug.log
yarn-error.log

# IDEs and editors
.idea/
.project
.classpath
.c9/
*.launch
.settings/
*.sublime-project
*.sublime-workspace

# Visual Studio Code
.vscode/*
!.vscode/settings.json
!.vscode/tasks.json
!.vscode/launch.json
!.vscode/extensions.json
.history/*

# Miscellaneous
/.angular
/.angular/cache
.sass-cache/
/.nx
/.nx/cache
/connect.lock
/coverage
/libpeerconnection.log
testem.log
/typings

# System files
.DS_Store
Thumbs.db
```

### Estrategia de Branches

#### Git Flow Recomendado

```
main (master)
  ├── develop
  │   ├── feature/nombre-funcionalidad
  │   ├── feature/otra-funcionalidad
  │   └── bugfix/nombre-bug
  ├── release/v1.0.0
  └── hotfix/nombre-hotfix
```

#### Tipos de Branches

1. **main/master**: Código de producción estable
2. **develop**: Código de desarrollo integrado
3. **feature/**: Nuevas funcionalidades
4. **bugfix/**: Corrección de bugs
5. **release/**: Preparación de releases
6. **hotfix/**: Correcciones urgentes en producción

#### Convención de Nombres

**Features**:
```
feature/login-authentication
feature/tiquetera-management
feature/payment-processing
```

**Bugfixes**:
```
bugfix/login-error-handling
bugfix/database-connection-timeout
```

**Releases**:
```
release/v1.0.0
release/v1.1.0
```

**Hotfixes**:
```
hotfix/security-patch
hotfix/critical-bug-fix
```

### Versionado Semántico

#### Formato: MAJOR.MINOR.PATCH

- **MAJOR**: Cambios incompatibles con versiones anteriores
- **MINOR**: Nuevas funcionalidades compatibles hacia atrás
- **PATCH**: Correcciones de bugs compatibles

#### Versiones Actuales

**Backend**: `1.0.0` (package.json)
**Frontend**: `0.0.1` (package.json)

#### Etiquetas (Tags)

**Crear tag**:
```bash
# Backend
cd backend
git tag -a v1.0.0 -m "Release version 1.0.0"
git push origin v1.0.0

# Frontend
cd tiquetera-app
git tag -a v0.0.1 -m "Release version 0.0.1"
git push origin v0.0.1
```

**Listar tags**:
```bash
git tag -l
```

**Verificar tag**:
```bash
git show v1.0.0
```

### Commits

#### Convención de Commits

**Formato**: `tipo(alcance): descripción`

**Tipos**:
- `feat`: Nueva funcionalidad
- `fix`: Corrección de bug
- `docs`: Cambios en documentación
- `style`: Formato, punto y coma, etc.
- `refactor`: Refactorización de código
- `test`: Agregar o modificar tests
- `chore`: Tareas de mantenimiento

**Ejemplos**:
```
feat(auth): agregar login con PIN
fix(orders): corregir cálculo de totales
docs(api): actualizar documentación de Swagger
refactor(services): optimizar servicio de tiqueteras
test(users): agregar tests unitarios para usuarios
chore(deps): actualizar dependencias
```

#### Mensajes de Commit

**Buenos ejemplos**:
```
feat(tiqueteras): implementar búsqueda por fecha
fix(pagos): corregir error en procesamiento de pagos
docs(readme): agregar instrucciones de instalación
refactor(services): extraer lógica común a servicio base
```

**Malos ejemplos**:
```
fix
cambios
actualización
bug fix
```

### Workflow de Desarrollo

#### 1. Crear Feature Branch

```bash
# Desde develop
git checkout develop
git pull origin develop

# Crear y cambiar a feature branch
git checkout -b feature/nueva-funcionalidad
```

#### 2. Desarrollo

```bash
# Hacer cambios
# ...

# Agregar cambios
git add .

# Commit
git commit -m "feat(module): descripción del cambio"

# Push
git push origin feature/nueva-funcionalidad
```

#### 3. Merge a Develop

```bash
# Volver a develop
git checkout develop
git pull origin develop

# Merge feature
git merge feature/nueva-funcionalidad

# Push
git push origin develop
```

#### 4. Release

```bash
# Crear release branch desde develop
git checkout develop
git checkout -b release/v1.1.0

# Hacer ajustes finales
# Actualizar versiones en package.json
# Actualizar CHANGELOG.md

# Merge a main
git checkout main
git merge release/v1.1.0

# Crear tag
git tag -a v1.1.0 -m "Release version 1.1.0"
git push origin v1.1.0

# Merge de vuelta a develop
git checkout develop
git merge release/v1.1.0
git push origin develop
```

#### 5. Hotfix

```bash
# Crear hotfix desde main
git checkout main
git checkout -b hotfix/critical-bug

# Hacer corrección
# ...

# Commit y push
git add .
git commit -m "fix(module): descripción del hotfix"
git push origin hotfix/critical-bug

# Merge a main
git checkout main
git merge hotfix/critical-bug
git tag -a v1.0.1 -m "Hotfix version 1.0.1"
git push origin v1.0.1

# Merge a develop
git checkout develop
git merge hotfix/critical-bug
git push origin develop
```

### Integración Continua (CI/CD)

#### GitHub Actions - Backend

**Crear archivo**: `.github/workflows/backend-ci.yml`

```yaml
name: Backend CI

on:
  push:
    branches: [ main, develop ]
  pull_request:
    branches: [ main, develop ]

jobs:
  test:
    runs-on: ubuntu-latest

    services:
      postgres:
        image: postgres:15
        env:
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: tiquetera_test
        options: >-
          --health-cmd pg_isready
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5
        ports:
          - 5432:5432

    steps:
    - uses: actions/checkout@v3
    
    - name: Setup Node.js
      uses: actions/setup-node@v3
      with:
        node-version: '18'
        cache: 'npm'
        cache-dependency-path: backend/package-lock.json
    
    - name: Install dependencies
      working-directory: ./backend
      run: npm ci
    
    - name: Run linter
      working-directory: ./backend
      run: npm run lint
    
    - name: Run tests
      working-directory: ./backend
      env:
        DB_HOST: localhost
        DB_PORT: 5432
        DB_USERNAME: postgres
        DB_PASSWORD: postgres
        DB_DATABASE: tiquetera_test
      run: npm test
    
    - name: Build
      working-directory: ./backend
      run: npm run build

  docker-build:
    runs-on: ubuntu-latest
    needs: test
    if: github.ref == 'refs/heads/main'
    
    steps:
    - uses: actions/checkout@v3
    
    - name: Set up Docker Buildx
      uses: docker/setup-buildx-action@v2
    
    - name: Login to Docker Hub
      uses: docker/login-action@v2
      with:
        username: ${{ secrets.DOCKER_USERNAME }}
        password: ${{ secrets.DOCKER_PASSWORD }}
    
    - name: Build and push
      uses: docker/build-push-action@v4
      with:
        context: ./backend
        push: true
        tags: |
          tiquetera/backend:latest
          tiquetera/backend:${{ github.sha }}
```

#### GitHub Actions - Frontend

**Crear archivo**: `.github/workflows/frontend-ci.yml`

```yaml
name: Frontend CI

on:
  push:
    branches: [ main, develop ]
  pull_request:
    branches: [ main, develop ]

jobs:
  test:
    runs-on: ubuntu-latest

    steps:
    - uses: actions/checkout@v3
    
    - name: Setup Node.js
      uses: actions/setup-node@v3
      with:
        node-version: '18'
        cache: 'npm'
        cache-dependency-path: tiquetera-app/package-lock.json
    
    - name: Install dependencies
      working-directory: ./tiquetera-app
      run: npm ci
    
    - name: Run linter
      working-directory: ./tiquetera-app
      run: npm run lint
    
    - name: Run tests
      working-directory: ./tiquetera-app
      run: npm test -- --watch=false --browsers=ChromeHeadless
    
    - name: Build
      working-directory: ./tiquetera-app
      run: npm run build -- --configuration=production
```

### CHANGELOG.md

**Formato recomendado**:

```markdown
# Changelog

Todos los cambios notables en este proyecto serán documentados en este archivo.

El formato está basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.0.0/),
y este proyecto adhiere a [Semantic Versioning](https://semver.org/lang/es/).

## [1.0.0] - 2024-01-15

### Agregado
- Sistema de autenticación con JWT
- Gestión de usuarios (CRUD)
- Gestión de tiqueteras
- Sistema de órdenes y pedidos
- Procesamiento de pagos
- Documentación Swagger

### Cambiado
- Mejoras en rendimiento de consultas
- Optimización de caché

### Corregido
- Error en cálculo de totales de órdenes
- Problema de conexión a base de datos

## [0.9.0] - 2024-01-01

### Agregado
- Versión inicial del sistema
```

---

## Procedimientos de Despliegue

### Desarrollo Local

#### Backend

```bash
cd backend
npm install
npm run start:dev
```

#### Frontend

```bash
cd tiquetera-app
npm install
npm start
```

### Staging

```bash
# Construir y desplegar con Docker Compose
docker-compose -f docker-compose.staging.yml up -d --build
```

### Producción

#### Opción 1: Docker Compose

```bash
# Con archivo de producción
docker-compose -f docker-compose.prod.yml up -d --build
```

#### Opción 2: Script de Despliegue

```bash
./deploy.sh
```

#### Opción 3: Manual

```bash
# Backend
cd backend
docker build -t tiquetera-backend:latest .
docker run -d --name backend -p 3000:3000 --env-file .env.production tiquetera-backend:latest

# Frontend
cd tiquetera-app
docker build -t tiquetera-frontend:latest .
docker run -d --name frontend -p 80:80 tiquetera-frontend:latest
```

### Verificación Post-Despliegue

```bash
# Verificar contenedores
docker ps

# Verificar logs
docker logs backend
docker logs frontend

# Verificar salud
curl http://localhost:3000/api
curl http://localhost:80
```

---

## Conclusión

Este documento proporciona una guía completa para el despliegue, requisitos del sistema y control de versiones del Sistema Tiquetera Restaurant. Siguiendo estas prácticas, se asegura un despliegue consistente, mantenible y escalable.

