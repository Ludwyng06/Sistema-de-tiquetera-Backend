# Documentación Técnica - Sistema Tiquetera Restaurant

## Tabla de Contenidos
1. [UI (Interfaz de Usuario)](#ui-interfaz-de-usuario)
2. [UX (Experiencia de Usuario)](#ux-experiencia-de-usuario)
3. [APIs](#apis)
4. [Base de Datos](#base-de-datos)
5. [Seguridad](#seguridad)

---

## UI (Interfaz de Usuario)

### Framework y Tecnologías

La aplicación frontend está desarrollada utilizando:

- **Ionic Framework 8.0**: Framework de desarrollo móvil multiplataforma
- **Angular 19.0**: Framework de desarrollo web
- **TypeScript**: Lenguaje de programación tipado
- **Capacitor 7.2**: Runtime nativo para aplicaciones móviles

### Arquitectura de Componentes

La aplicación sigue una arquitectura modular basada en roles de usuario:

#### Estructura de Módulos

```
src/app/
├── admin/          # Módulo de administración
├── mesero/         # Módulo para meseros
├── cajero/         # Módulo para cajeros
├── cliente/        # Módulo para clientes
├── login/          # Página de inicio de sesión
├── guards/         # Guards de autenticación y autorización
├── interceptors/   # Interceptores HTTP
└── services/       # Servicios de comunicación con API
```

### Componentes Principales

#### 1. Login (`login.page`)
- **Ubicación**: `src/app/login/login.page.html`
- **Características**:
  - Formulario de autenticación con validación
  - Campos: Usuario y Contraseña
  - Manejo de errores con mensajes informativos
  - Diseño responsive con Ionic Components
  - Iconos descriptivos (person, lock-closed)

#### 2. Dashboards por Rol

**Admin Dashboard** (`admin-dashboard.component`)
- Gestión completa del sistema
- Acceso a todas las funcionalidades administrativas

**Mesero Dashboard** (`mesero-dashboard.component`)
- Gestión de mesas y órdenes
- Creación y seguimiento de pedidos

**Cajero Dashboard** (`cajero-dashboard.component`)
- Procesamiento de pagos
- Gestión de tiqueteras
- Reportes diarios

**Cliente Dashboard** (`cliente-dashboard.component`)
- Visualización de tiqueteras propias
- Historial de consumos
- Detalle de tickets

### Sistema de Temas y Estilos

#### Variables de Tema (`variables.scss`)

La aplicación utiliza un sistema de temas basado en CSS Variables de Ionic:

- **Colores Primarios**: 
  - Primary: `#3880ff` (Azul)
  - Secondary: `#3dc2ff` (Cian)
  - Success: `#2dd36f` (Verde)
  - Warning: `#ffc409` (Amarillo)
  - Danger: `#eb445a` (Rojo)

- **Modo Oscuro**: 
  - Soporte completo para modo oscuro
  - Variables adaptativas según preferencias del sistema
  - Fondo oscuro personalizado (`#000000`)

- **Componentes Estilizados**:
  - Cards con fondo oscuro (`#1c1c1d`)
  - Toolbars con colores adaptativos
  - Items con fondo personalizado

### Componentes Ionic Utilizados

- `ion-header`: Encabezado de páginas
- `ion-toolbar`: Barra de herramientas
- `ion-content`: Contenedor principal de contenido
- `ion-card`: Tarjetas para agrupar información
- `ion-button`: Botones con múltiples estilos
- `ion-input`: Campos de entrada de texto
- `ion-item`: Elementos de lista
- `ion-icon`: Iconos de Ionicons
- `ion-spinner`: Indicadores de carga
- `ion-toast`: Notificaciones toast

### Responsive Design

- Diseño adaptativo para diferentes tamaños de pantalla
- Soporte para dispositivos móviles y tablets
- Optimización para orientación vertical y horizontal

---

## UX (Experiencia de Usuario)

### Flujo de Navegación

#### 1. Autenticación

**Ruta**: `/login`

El usuario inicia en la página de login donde puede:
- Ingresar credenciales (usuario/contraseña)
- Autenticarse como cliente con PIN y cédula
- Recuperar contraseña (opción disponible)

**Después del login exitoso**:
- Redirección automática según el rol del usuario
- Almacenamiento de token y datos de usuario en almacenamiento local
- Inicialización de sesión persistente

#### 2. Rutas por Rol

**Rutas Protegidas con Guards**:

```typescript
/admin    → Solo usuarios con rol 'admin'
/mesero   → Solo usuarios con rol 'mesero'
/cajero   → Solo usuarios con rol 'cajero'
/cliente  → Solo usuarios con rol 'cliente'
```

#### 3. Flujos de Usuario por Rol

##### Admin
1. Dashboard principal con resumen del sistema
2. Gestión de usuarios (CRUD completo)
3. Gestión de categorías y productos
4. Gestión de mesas
5. Gestión de tiqueteras
6. Configuración de precios de comidas
7. Reportes y estadísticas
8. Gestión de estados del sistema

##### Mesero
1. Dashboard con mesas activas
2. Búsqueda de tiqueteras por cliente/PIN
3. Creación de órdenes por mesa
4. Gestión de pedidos activos
5. Visualización de detalles de pedidos
6. Actualización de estados de órdenes

##### Cajero
1. Dashboard con resumen de operaciones
2. Búsqueda de tiqueteras
3. Procesamiento de pagos
4. Registro de consumos en tiqueteras
5. Lista de órdenes pendientes
6. Reporte diario de ventas
7. Detalle de órdenes para pago

##### Cliente
1. Dashboard con resumen de tiqueteras propias
2. Visualización de detalle de tiquetera
3. Historial de tickets/consumos
4. Detalle de consumo por día
5. Consulta de saldo disponible

### Guardas de Navegación

**AuthGuard** (`guards/auth.guard.ts`):
- Verifica autenticación antes de acceder a rutas protegidas
- Valida roles de usuario para rutas específicas
- Redirige automáticamente según el rol si no tiene permisos
- Muestra mensajes informativos mediante toasts

### Manejo de Estados

- **Almacenamiento Local**: Uso de `@ionic/storage-angular` para persistencia
- **Estado de Usuario**: Gestión mediante `BehaviorSubject` en `AuthService`
- **Tokens JWT**: Almacenados de forma segura en storage local
- **Sincronización**: Carga automática de datos al iniciar la aplicación

### Feedback al Usuario

- **Toasts**: Notificaciones no intrusivas para acciones importantes
- **Spinners**: Indicadores de carga durante operaciones asíncronas
- **Mensajes de Error**: Mensajes descriptivos y contextuales
- **Validación de Formularios**: Validación en tiempo real con mensajes claros

### Optimización de Experiencia

- **Lazy Loading**: Carga diferida de módulos para mejorar rendimiento
- **Interceptores HTTP**: Manejo centralizado de errores y autenticación
- **Cache**: Implementación de caché para datos frecuentemente accedidos
- **Offline Support**: Preparado para funcionar con almacenamiento local

---

## APIs

### Arquitectura del Backend

El backend está desarrollado con:

- **NestJS 10.0**: Framework Node.js para aplicaciones escalables
- **TypeORM**: ORM para gestión de base de datos
- **PostgreSQL**: Base de datos relacional
- **Swagger/OpenAPI**: Documentación automática de APIs
- **JWT**: Autenticación basada en tokens

### Base URL

```
http://localhost:3000/api
```

### Documentación Swagger

La documentación interactiva está disponible en:
- `http://localhost:3000/api/docs`
- `http://localhost:3000/api`
- `http://localhost:3000/docs`

### Endpoints Principales

#### 1. Autenticación (`/api/auth`)

##### POST `/api/auth/login`
Iniciar sesión con usuario y contraseña.

**Request Body**:
```json
{
  "username": "admin1",
  "password": "contraseña"
}
```

**Response**:
```json
{
  "access_token": "jwt_token_here",
  "user": {
    "id": "uuid",
    "username": "admin1",
    "role": "admin",
    "nombre": "Nombre Usuario"
  }
}
```

##### POST `/api/auth/login-pin`
Iniciar sesión como cliente con cédula y PIN.

**Request Body**:
```json
{
  "cedula": "1234567890",
  "pin": "1234"
}
```

**Response**: Similar a `/login`

---

#### 2. Usuarios (`/api/users`)

##### GET `/api/users`
Listar todos los usuarios (requiere autenticación).

##### POST `/api/users`
Crear un nuevo usuario.

##### GET `/api/users/:id`
Obtener usuario por ID.

##### PUT `/api/users/:id`
Actualizar usuario.

##### DELETE `/api/users/:id`
Eliminar usuario.

##### GET `/api/users/role/:role`
Obtener usuarios por rol (admin, cajero, mesero, cliente).

##### GET `/api/users/search-clientes?query=texto`
Buscar clientes por nombre o cédula.

##### GET `/api/users/search-by-pin?pin=1234`
Buscar usuario por PIN.

---

#### 3. Mesas (`/api/mesas`)

##### GET `/api/mesas`
Obtener todas las mesas.

##### POST `/api/mesas`
Crear una nueva mesa.

**Request Body**:
```json
{
  "zona": "Terraza",
  "estado": "uuid-estado"
}
```

##### GET `/api/mesas/:id`
Obtener mesa por ID.

##### PATCH `/api/mesas/:id`
Actualizar mesa.

##### DELETE `/api/mesas/:id`
Eliminar mesa.

---

#### 4. Tiqueteras (`/api/tiqueteras`)

##### GET `/api/tiqueteras`
Obtener todas las tiqueteras.

##### POST `/api/tiqueteras`
Crear una nueva tiquetera.

**Request Body**:
```json
{
  "cliente_id": "uuid-del-cliente",
  "saldoInicial": 30,
  "price": 225000,
  "fechaVencimiento": "2023-12-31",
  "activa": true
}
```

##### GET `/api/tiqueteras/:id`
Obtener tiquetera por ID.

##### GET `/api/tiqueteras/cliente/:clienteId`
Obtener tiqueteras de un cliente específico.

##### GET `/api/tiqueteras/buscar/:termino`
Buscar tiqueteras por nombre de cliente, PIN o ID.

##### GET `/api/tiqueteras/fecha/:fecha`
Obtener tiqueteras creadas en una fecha específica (formato: YYYY-MM-DD).

##### POST `/api/tiqueteras/:id/cargar`
Cargar saldo a una tiquetera.

**Request Body**:
```json
{
  "tiquetera_id": "uuid",
  "tipo": "carga",
  "monto": 50,
  "descripcion": "Carga inicial"
}
```

##### POST `/api/tiqueteras/:id/consumir`
Registrar consumo en una tiquetera.

**Request Body**:
```json
{
  "tiquetera_id": "uuid",
  "tipo": "consumo",
  "monto": -10,
  "pedido_id": "uuid-opcional",
  "descripcion": "Consumo de comida"
}
```

##### GET `/api/tiqueteras/:id/movimientos`
Obtener historial de movimientos de una tiquetera.

##### POST `/api/tiqueteras/:id/validar-consumo`
Validar si una tiquetera puede cubrir un consumo.

##### PATCH `/api/tiqueteras/:id`
Actualizar tiquetera.

##### DELETE `/api/tiqueteras/:id`
Desactivar tiquetera (soft delete).

---

#### 5. Productos (`/api/productos`)

##### GET `/api/productos`
Obtener todos los productos.

##### POST `/api/productos`
Crear un nuevo producto.

##### GET `/api/productos/:id`
Obtener producto por ID.

##### GET `/api/productos/categoria/:categoriaId`
Obtener productos por categoría.

##### PATCH `/api/productos/:id`
Actualizar producto.

##### DELETE `/api/productos/:id`
Eliminar producto.

---

#### 6. Categorías (`/api/categorias`)

##### GET `/api/categorias`
Obtener todas las categorías.

##### POST `/api/categorias`
Crear una nueva categoría.

##### GET `/api/categorias/:id`
Obtener categoría por ID.

##### PATCH `/api/categorias/:id`
Actualizar categoría.

##### DELETE `/api/categorias/:id`
Eliminar categoría.

---

#### 7. Órdenes (`/api/ordenes`)

##### GET `/api/ordenes`
Obtener todas las órdenes.

##### POST `/api/ordenes`
Crear una nueva orden.

##### GET `/api/ordenes/:id`
Obtener orden por ID.

##### GET `/api/ordenes/estados`
Obtener todos los estados de orden disponibles.

##### GET `/api/ordenes/top-productos?limit=5`
Obtener productos más vendidos.

##### PATCH `/api/ordenes/:id/estado`
Actualizar estado de una orden.

**Request Body**:
```json
{
  "estadoid": "uuid-estado"
}
```

##### POST `/api/ordenes/recalcular-totales-cero`
Recalcular totales de órdenes con total en cero.

---

#### 8. Pedidos (`/api/pedidos`)

##### GET `/api/pedidos`
Obtener todos los pedidos.

##### POST `/api/pedidos`
Crear un nuevo pedido.

##### GET `/api/pedidos/:id`
Obtener pedido por ID.

##### GET `/api/pedidos/orden/:ordenId`
Obtener pedidos por orden.

##### GET `/api/pedidos/cliente/:clienteId`
Obtener pedidos por cliente.

##### PATCH `/api/pedidos/:id`
Actualizar pedido.

##### DELETE `/api/pedidos/:id`
Eliminar pedido.

---

#### 9. Pagos (`/api/pagos`)

##### POST `/api/pagos`
Procesar un nuevo pago.

**Request Body**:
```json
{
  "pedido_id": "uuid",
  "metodo_pago": "tiquetera|efectivo",
  "monto": 50000,
  "tiquetera_id": "uuid-opcional"
}
```

##### POST `/api/pagos/:id/cancelar`
Cancelar un pago existente.

##### GET `/api/pagos/fecha?fecha=2024-01-15`
Obtener pagos por fecha.

##### GET `/api/pagos/pedido/:id`
Obtener pagos por pedido.

---

#### 10. Estados (`/api/estados`)

##### GET `/api/estados`
Obtener todos los estados del sistema.

##### POST `/api/estados`
Crear un nuevo estado.

##### GET `/api/estados/:id`
Obtener estado por ID.

##### PATCH `/api/estados/:id`
Actualizar estado.

##### DELETE `/api/estados/:id`
Eliminar estado.

---

#### 11. Comidas (`/api/comidas`)

##### GET `/api/comidas?tipo=tipo_comida`
Obtener comidas filtradas por tipo.

##### GET `/api/comidas/tipos`
Obtener todos los tipos de comida.

##### POST `/api/comidas`
Crear una nueva comida.

##### GET `/api/comidas/:id`
Obtener comida por ID.

##### PUT `/api/comidas/:id`
Actualizar comida.

##### DELETE `/api/comidas/:id`
Eliminar comida.

##### POST `/api/comidas/tipos`
Crear un nuevo tipo de comida.

##### GET `/api/comidas/tipos/:id`
Obtener tipo de comida por ID.

##### PUT `/api/comidas/tipos/:id`
Actualizar tipo de comida.

##### DELETE `/api/comidas/tipos/:id`
Eliminar tipo de comida.

---

#### 12. Configuración de Precios (`/api/config-precios-comidas`)

##### GET `/api/config-precios-comidas`
Obtener configuración de precios de comidas.

##### PUT `/api/config-precios-comidas`
Actualizar configuración de precios.

---

### Características de las APIs

#### Validación
- Uso de `class-validator` para validación de DTOs
- Validación automática mediante `ValidationPipe`
- Mensajes de error descriptivos

#### Transformación
- Transformación automática de datos con `class-transformer`
- Conversión de tipos automática

#### Documentación
- Documentación automática con Swagger
- Ejemplos de request/response
- Descripciones detalladas de cada endpoint

#### Seguridad
- Autenticación JWT requerida en la mayoría de endpoints
- Protección por roles mediante guards
- Endpoints públicos marcados con decorador `@Public()`

---

## Base de Datos

### Sistema de Gestión

- **SGBD**: PostgreSQL
- **ORM**: TypeORM
- **Migraciones**: Soporte para migraciones de base de datos

### Esquema de Base de Datos

#### Tipos ENUM

```sql
CREATE TYPE user_role AS ENUM ('admin', 'cajero', 'mesero', 'cliente');
CREATE TYPE mesa_estado AS ENUM ('abierta', 'cerrada');
CREATE TYPE orden_estado AS ENUM ('abierta', 'completa');
CREATE TYPE metodo_pago AS ENUM ('tiquetera', 'efectivo');
CREATE TYPE estado_pago AS ENUM ('pagado', 'pendiente');
```

### Tablas Principales

#### 1. `users` - Usuarios del Sistema

```sql
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre VARCHAR(100) NOT NULL,
    cedula VARCHAR(20) UNIQUE,
    usuario VARCHAR(50) UNIQUE,
    pin VARCHAR(6),
    contrasena VARCHAR(255) NOT NULL,
    rol user_role NOT NULL,
    activo BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

**Campos**:
- `id`: Identificador único (UUID)
- `nombre`: Nombre completo del usuario
- `cedula`: Cédula única (opcional)
- `usuario`: Nombre de usuario único
- `pin`: PIN de 6 dígitos para clientes
- `contrasena`: Contraseña hasheada con bcrypt
- `rol`: Rol del usuario (admin, cajero, mesero, cliente)
- `activo`: Estado activo/inactivo
- `created_at`, `updated_at`: Timestamps automáticos

**Índices**:
- `idx_users_cedula` en `cedula`
- `idx_users_usuario` en `usuario`

---

#### 2. `mesas` - Mesas del Restaurante

```sql
CREATE TABLE mesas (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    numero INTEGER NOT NULL UNIQUE,
    nombre VARCHAR(50),
    estado mesa_estado DEFAULT 'cerrada',
    posicion_x INTEGER,
    posicion_y INTEGER,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

**Campos**:
- `id`: Identificador único (UUID)
- `numero`: Número único de la mesa
- `nombre`: Nombre descriptivo (opcional)
- `estado`: Estado de la mesa (abierta, cerrada)
- `posicion_x`, `posicion_y`: Coordenadas para visualización
- `created_at`, `updated_at`: Timestamps automáticos

**Índices**:
- `idx_mesas_numero` en `numero`

---

#### 3. `tiqueteras` - Tiqueteras de Clientes

```sql
CREATE TABLE tiqueteras (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    cliente_id UUID REFERENCES users(id) ON DELETE CASCADE,
    total_asignado INTEGER NOT NULL,
    usados INTEGER DEFAULT 0,
    pendientes INTEGER DEFAULT 0,
    activo BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

**Campos**:
- `id`: Identificador único (UUID)
- `cliente_id`: Referencia al usuario cliente
- `total_asignado`: Total de tickets asignados
- `usados`: Tickets ya utilizados
- `pendientes`: Tickets pendientes de uso
- `activo`: Estado activo/inactivo
- `created_at`, `updated_at`: Timestamps automáticos

**Relaciones**:
- Foreign Key a `users(id)` con CASCADE DELETE

**Índices**:
- `idx_tiqueteras_cliente` en `cliente_id`

---

#### 4. `categorias` - Categorías de Productos

```sql
CREATE TABLE categorias (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre VARCHAR(50) NOT NULL UNIQUE,
    descripcion TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

**Campos**:
- `id`: Identificador único (UUID)
- `nombre`: Nombre único de la categoría
- `descripcion`: Descripción detallada (opcional)
- `created_at`, `updated_at`: Timestamps automáticos

---

#### 5. `productos` - Productos del Menú

```sql
CREATE TABLE productos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre VARCHAR(100) NOT NULL,
    descripcion TEXT,
    precio DECIMAL(10,2) NOT NULL,
    categoria_id UUID REFERENCES categorias(id) ON DELETE SET NULL,
    disponible BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

**Campos**:
- `id`: Identificador único (UUID)
- `nombre`: Nombre del producto
- `descripcion`: Descripción detallada (opcional)
- `precio`: Precio en formato decimal (10,2)
- `categoria_id`: Referencia a la categoría
- `disponible`: Estado de disponibilidad
- `created_at`, `updated_at`: Timestamps automáticos

**Relaciones**:
- Foreign Key a `categorias(id)` con SET NULL on delete

**Índices**:
- `idx_productos_categoria` en `categoria_id`

---

#### 6. `ordenes` - Órdenes de Mesa

```sql
CREATE TABLE ordenes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    mesa_id UUID REFERENCES mesas(id) ON DELETE SET NULL,
    mesero_id UUID REFERENCES users(id) ON DELETE SET NULL,
    estado orden_estado DEFAULT 'abierta',
    total DECIMAL(10,2) DEFAULT 0,
    observaciones TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

**Campos**:
- `id`: Identificador único (UUID)
- `mesa_id`: Referencia a la mesa
- `mesero_id`: Referencia al mesero asignado
- `estado`: Estado de la orden (abierta, completa)
- `total`: Total calculado de la orden
- `observaciones`: Notas adicionales
- `created_at`, `updated_at`: Timestamps automáticos

**Relaciones**:
- Foreign Key a `mesas(id)` con SET NULL on delete
- Foreign Key a `users(id)` con SET NULL on delete

**Índices**:
- `idx_ordenes_mesa` en `mesa_id`
- `idx_ordenes_mesero` en `mesero_id`

---

#### 7. `pedidos` - Pedidos de Clientes

```sql
CREATE TABLE pedidos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    orden_id UUID REFERENCES ordenes(id) ON DELETE CASCADE,
    cliente_id UUID REFERENCES users(id) ON DELETE SET NULL,
    metodo_pago metodo_pago,
    estado_pago estado_pago DEFAULT 'pendiente',
    total DECIMAL(10,2) NOT NULL,
    fecha_hora TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

**Campos**:
- `id`: Identificador único (UUID)
- `orden_id`: Referencia a la orden asociada
- `cliente_id`: Referencia al cliente
- `metodo_pago`: Método de pago (tiquetera, efectivo)
- `estado_pago`: Estado del pago (pagado, pendiente)
- `total`: Total del pedido
- `fecha_hora`: Fecha y hora del pedido
- `created_at`, `updated_at`: Timestamps automáticos

**Relaciones**:
- Foreign Key a `ordenes(id)` con CASCADE DELETE
- Foreign Key a `users(id)` con SET NULL on delete

**Índices**:
- `idx_pedidos_orden` en `orden_id`
- `idx_pedidos_cliente` en `cliente_id`

---

#### 8. `pedido_productos` - Detalles de Productos en Pedidos

```sql
CREATE TABLE pedido_productos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pedido_id UUID REFERENCES pedidos(id) ON DELETE CASCADE,
    producto_id UUID REFERENCES productos(id) ON DELETE SET NULL,
    cantidad INTEGER NOT NULL,
    precio_unitario DECIMAL(10,2) NOT NULL,
    observaciones TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

**Campos**:
- `id`: Identificador único (UUID)
- `pedido_id`: Referencia al pedido
- `producto_id`: Referencia al producto
- `cantidad`: Cantidad del producto
- `precio_unitario`: Precio unitario al momento de la venta
- `observaciones`: Notas adicionales
- `created_at`, `updated_at`: Timestamps automáticos

**Relaciones**:
- Foreign Key a `pedidos(id)` con CASCADE DELETE
- Foreign Key a `productos(id)` con SET NULL on delete

**Índices**:
- `idx_pedido_productos_pedido` en `pedido_id`
- `idx_pedido_productos_producto` en `producto_id`

---

#### 9. `cierres_caja` - Cierres de Caja Diarios

```sql
CREATE TABLE cierres_caja (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    cajero_id UUID REFERENCES users(id) ON DELETE SET NULL,
    fecha DATE NOT NULL,
    hora TIME NOT NULL,
    total_efectivo DECIMAL(10,2) NOT NULL,
    total_tickets INTEGER NOT NULL,
    ordenes_cerradas INTEGER NOT NULL,
    observaciones TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

**Campos**:
- `id`: Identificador único (UUID)
- `cajero_id`: Referencia al cajero que realiza el cierre
- `fecha`: Fecha del cierre
- `hora`: Hora del cierre
- `total_efectivo`: Total en efectivo recaudado
- `total_tickets`: Total de tickets procesados
- `ordenes_cerradas`: Número de órdenes cerradas
- `observaciones`: Notas adicionales
- `created_at`: Timestamp de creación

**Relaciones**:
- Foreign Key a `users(id)` con SET NULL on delete

**Índices**:
- `idx_cierres_caja_fecha` en `fecha`

---

### Relaciones entre Tablas

```
users (1) ──< (N) tiqueteras
users (1) ──< (N) ordenes (como mesero)
users (1) ──< (N) pedidos (como cliente)
users (1) ──< (N) cierres_caja (como cajero)

mesas (1) ──< (N) ordenes

categorias (1) ──< (N) productos

ordenes (1) ──< (N) pedidos
pedidos (1) ──< (N) pedido_productos
productos (1) ──< (N) pedido_productos
```

### Configuración de Base de Datos

**Variables de Entorno**:
```env
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=${DB_PASSWORD}
DB_DATABASE=tiquetera_prod
```

**Características**:
- `synchronize: false` - Las migraciones se manejan manualmente
- `logging: true` en desarrollo, `false` en producción
- Uso de UUIDs como identificadores primarios
- Timestamps automáticos con `CURRENT_TIMESTAMP`

---

## Seguridad

### Autenticación

#### Sistema de Autenticación JWT

La aplicación utiliza **JSON Web Tokens (JWT)** para autenticación:

**Backend** (`backend/src/auth/`):
- **JwtStrategy**: Estrategia de Passport para validar tokens JWT
- **JwtService**: Servicio para generar y verificar tokens
- **AuthService**: Lógica de negocio para login y validación

**Proceso de Autenticación**:

1. **Login con Usuario/Contraseña**:
   ```typescript
   POST /api/auth/login
   {
     "username": "usuario",
     "password": "contraseña"
   }
   ```
   - Validación de credenciales
   - Hash de contraseña con `bcrypt`
   - Generación de token JWT
   - Retorno de token y datos de usuario

2. **Login con PIN (Clientes)**:
   ```typescript
   POST /api/auth/login-pin
   {
     "cedula": "1234567890",
     "pin": "1234"
   }
   ```
   - Validación de cédula y PIN
   - Verificación de rol cliente
   - Generación de token JWT

**Estructura del Token JWT**:
```json
{
  "sub": "user-uuid",
  "username": "usuario",
  "role": "admin|cajero|mesero|cliente",
  "iat": 1234567890,
  "exp": 1234571490
}
```

#### Frontend - Manejo de Tokens

**AuthService** (`tiquetera-app/src/app/services/auth.service.ts`):
- Almacenamiento de token en `@ionic/storage-angular`
- Gestión de estado de usuario con `BehaviorSubject`
- Métodos para verificar autenticación y roles

**AuthInterceptor** (`tiquetera-app/src/app/interceptors/auth.interceptor.ts`):
- Intercepta todas las peticiones HTTP
- Agrega automáticamente el header `Authorization: Bearer {token}`
- Solo aplica a URLs del API

### Autorización

#### Guards de NestJS

**JwtAuthGuard** (`backend/src/auth/guards/jwt-auth.guard.ts`):
- Valida la presencia y validez del token JWT
- Extrae información del usuario del token
- Protege endpoints que requieren autenticación

**RolesGuard** (`backend/src/auth/roles.guard.ts`):
- Verifica roles de usuario
- Compara rol del usuario con roles requeridos
- Permite acceso si el usuario tiene alguno de los roles requeridos

**Uso de Guards**:
```typescript
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'cajero')
@Get('endpoint-protegido')
```

#### Guards de Angular

**AuthGuard** (`tiquetera-app/src/app/guards/auth.guard.ts`):
- Protege rutas del frontend
- Verifica autenticación antes de permitir acceso
- Valida roles para rutas específicas
- Redirige automáticamente según el rol

**Uso en Rutas**:
```typescript
{
  path: 'admin',
  loadChildren: () => import('./admin/admin.routes').then(m => m.routes),
  canActivate: [AuthGuard],
  data: { roles: ['admin'] }
}
```

### Protección de Contraseñas

#### Hashing con bcrypt

**Backend**:
- Contraseñas hasheadas con `bcrypt` (salt rounds: 10)
- Comparación segura de contraseñas sin almacenar texto plano
- PINs almacenados en texto plano (solo para clientes, 6 dígitos)

**Ejemplo de Hash**:
```typescript
const hashedPassword = await bcrypt.hash(password, 10);
const isValid = await bcrypt.compare(password, hashedPassword);
```

### Seguridad HTTP

#### Configuración del Servidor

**Helmet** (`backend/src/main.ts`):
- Middleware de seguridad HTTP
- Protección contra ataques comunes
- Headers de seguridad configurados

**CORS**:
```typescript
app.enableCors({
  origin: ['http://localhost:4200', 'http://localhost:4201', 'http://localhost:8100'],
  methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
  credentials: true,
});
```

**Compresión**:
- Uso de `compression` para reducir tamaño de respuestas
- Mejora de rendimiento y seguridad

**Morgan**:
- Logger de solicitudes HTTP
- Monitoreo y auditoría de accesos

### Validación de Datos

#### Backend

**class-validator**:
- Validación automática de DTOs
- Validación de tipos y formatos
- Mensajes de error descriptivos

**ValidationPipe**:
```typescript
app.useGlobalPipes(new ValidationPipe({
  whitelist: true,      // Elimina propiedades no definidas
  transform: true,      // Transforma tipos automáticamente
}));
```

#### Frontend

- Validación de formularios con Angular Reactive Forms
- Validación en tiempo real
- Mensajes de error contextuales

### Manejo de Errores

#### Interceptores de Error

**ErrorInterceptor** (`tiquetera-app/src/app/interceptors/error.interceptor.ts`):
- Captura errores HTTP globalmente
- Manejo centralizado de errores
- Mensajes de error amigables para el usuario

**Tipos de Errores Manejados**:
- Errores de conexión (status 0)
- Errores de autenticación (401)
- Errores de autorización (403)
- Errores del servidor (500+)

### Seguridad de Almacenamiento

#### Frontend

**@ionic/storage-angular**:
- Almacenamiento local seguro
- Tokens y datos de usuario almacenados localmente
- Persistencia entre sesiones

**Datos Almacenados**:
- `token`: Token JWT de autenticación
- `user`: Datos del usuario autenticado

### Endpoints Públicos

**Decorador @Public()**:
- Marca endpoints que no requieren autenticación
- Útil para endpoints de registro o información pública

**Ejemplo**:
```typescript
@Public()
@Post('register')
async register(@Body() dto: RegisterDto) {
  // Endpoint público
}
```

### Mejores Prácticas Implementadas

1. **Tokens JWT con Expiración**: Tokens con tiempo de vida limitado
2. **Validación de Entrada**: Validación estricta de todos los datos de entrada
3. **Principio de Menor Privilegio**: Usuarios solo acceden a lo necesario según su rol
4. **Protección de Rutas**: Rutas protegidas tanto en backend como frontend
5. **Logging de Seguridad**: Registro de intentos de acceso y errores
6. **Headers de Seguridad**: Configuración de headers HTTP seguros
7. **CORS Configurado**: Orígenes permitidos específicamente definidos
8. **Almacenamiento Seguro**: Tokens almacenados de forma segura en el cliente

### Consideraciones de Seguridad

⚠️ **Notas Importantes**:

1. **PIN en Texto Plano**: Los PINs de clientes se almacenan sin hash. Considerar implementar hash para mayor seguridad.

2. **Secret Key**: En producción, el `JWT_SECRET` debe ser una clave fuerte y almacenada en variables de entorno.

3. **HTTPS**: En producción, se debe usar HTTPS para proteger las comunicaciones.

4. **Rate Limiting**: Considerar implementar límites de tasa para prevenir ataques de fuerza bruta.

5. **Validación de Entrada**: Asegurar validación exhaustiva en todos los endpoints.

6. **Auditoría**: Implementar logs de auditoría para operaciones sensibles.

---

## Conclusión

Este documento proporciona una visión completa de la arquitectura técnica del Sistema Tiquetera Restaurant, cubriendo aspectos de UI/UX, APIs, Base de Datos y Seguridad. El sistema está diseñado con una arquitectura modular, escalable y segura, utilizando tecnologías modernas y mejores prácticas de desarrollo.

Para más información sobre endpoints específicos, consultar la documentación Swagger en `http://localhost:3000/api/docs`.

