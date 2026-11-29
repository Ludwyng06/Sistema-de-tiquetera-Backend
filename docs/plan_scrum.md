# Plan Scrum - Tiquetera Restaurant App

## 📋 Resumen del Proyecto

## 🏃‍♂️ SPRINT 1 (2 semanas) - Creacion del Backend
Objetivo: Establecer la arquitectura base del backend con autenticación

### 📖 Historias de Usuario Implementadas

#### HU-001: Configuración del Proyecto Backend
Como desarrollador  
Quiero tener la base del proyecto NestJS configurada  
Para comenzar el desarrollo del sistema  

Criterios de Aceptación:
- ✅ Proyecto NestJS inicializado
- ✅ Configuración de TypeORM con PostgreSQL
- ✅ Estructura de módulos básica
- ✅ Variables de entorno configuradas

Puntos: 8

#### HU-002: Sistema de Autenticación JWT
Como usuario del sistema  
Quiero autenticarme de forma segura según mi rol  
Para acceder a las funcionalidades correspondientes  

Criterios de Aceptación:
- ✅ Módulo de autenticación implementado
- ✅ JWT Strategy configurado
- ✅ Guards de autenticación y roles
- ✅ Login y validación de usuarios
- ✅ Decoradores para rutas públicas y roles

Puntos: 13

#### HU-003: Entidad Usuario y Gestión Básica
    Como administrador  
    Quiero gestionar usuarios del sistema  
    Para controlar accesos y roles  

Criterios de Aceptación:
- ✅ Entidad User definida
- ✅ Módulo Users con CRUD básico
- ✅ Encriptación de contraseñas con bcrypt
- ✅ Validaciones con class-validator

Puntos: 8

Total Sprint 1: 29 puntos

---

## 🏃‍♂️ SPRINT 2 (2 semanas) - Entidades Principales del Backend
Objetivo: Implementar las entidades core del negocio

### 📖 Historias de Usuario Implementadas

#### HU-004: Sistema de Mesas
Como mesero  
Quiero gestionar las mesas del restaurante  
Para organizar el servicio  

Criterios de Aceptación:
- ✅ Entidad Mesa implementada
- ✅ Módulo Mesas con CRUD completo
- ✅ Estados de mesa (libre, ocupada, reservada)
- ✅ Validaciones de negocio

Puntos: 8

#### HU-005: Sistema de Productos y Categorías
Como administrador  
Quiero gestionar el catálogo de productos  
Para mantener actualizado el menú  

Criterios de Aceptación:
- ✅ Entidad Categoria implementada
- ✅ Entidad Producto implementada
- ✅ Relación entre productos y categorías
- ✅ Módulos con CRUD completo
- ✅ DTOs de validación

Puntos: 13

#### HU-006: Sistema de Estados
Como desarrollador  
Quiero gestionar estados del sistema  
Para controlar flujos de trabajo  

Criterios de Aceptación:
- ✅ Entidad Estado implementada
- ✅ Módulo Estados con CRUD
- ✅ Estados para diferentes entidades

Puntos: 5

Total Sprint 2: 26 puntos

---

## 🏃‍♂️ SPRINT 3 (2 semanas) - Sistema de Tiqueteras (Backend)
Objetivo: Implementar el core del negocio - gestión de tiqueteras

### 📖 Historias de Usuario Implementadas

#### HU-007: Entidades de Tiqueteras
Como cliente  
Quiero tener una tiquetera para realizar pagos  
Para usar el sistema de tickets del restaurante  

Criterios de Aceptación:
- ✅ Entidad Tiquetera implementada
- ✅ Entidad MovimientoTiquetera implementada
- ✅ Relaciones con usuarios y transacciones
- ✅ Campos de saldo y estado

Puntos: 8

#### HU-008: Lógica de Negocio de Tiqueteras
Como cajero  
Quiero gestionar tiqueteras y movimientos  
Para controlar recargas y consumos  

Criterios de Aceptación:
- ✅ Servicio TiqueterasService con lógica completa
- ✅ Métodos para recargas y consumos
- ✅ Validaciones de saldo
- ✅ Histórico de movimientos
- ✅ Cálculos automáticos de saldo

Puntos: 21

#### HU-009: API de Tiqueteras
Como frontend  
Quiero consumir APIs de tiqueteras  
Para integrar la funcionalidad en la interfaz  

Criterios de Aceptación:
- ✅ Controller con endpoints completos
- ✅ GET, POST, PUT, DELETE implementados
- ✅ Filtros y búsquedas
- ✅ Paginación
- ✅ Manejo de errores

Puntos: 13

Total Sprint 3: 42 puntos

---

## 🏃‍♂️ SPRINT 4 (2 semanas) - Sistema de Órdenes y Comidas (Backend)
Objetivo: Completar el sistema de pedidos y gestión de comidas

### 📖 Historias de Usuario Implementadas

#### HU-010: Sistema de Órdenes
Como mesero  
Quiero crear y gestionar órdenes  
Para atender a los clientes  

Criterios de Aceptación:
- ✅ Entidad Orden implementada
- ✅ Entidad OrdenCliente implementada
- ✅ Entidad OrdenClienteProducto implementada
- ✅ Relaciones entre órdenes, clientes y productos
- ✅ Estados de órdenes

Puntos: 13

#### HU-011: Sistema de Comidas y Tipos
    Como administrador  
    Quiero gestionar comidas y tipos de comida  
    Para organizar el menú del restaurante  

Criterios de Aceptación:
- ✅ Entidad Comida implementada
- ✅ Entidad TipoComida implementada
- ✅ Módulo Comidas con CRUD
- ✅ Relaciones entre comidas y tipos
- ✅ Sistema de precios de comidas

Puntos: 13

#### HU-012: Sistema de Pedidos
Como cliente  
Quiero realizar pedidos  
Para solicitar comida del restaurante  

Criterios de Aceptación:
- ✅ Entidad Pedido implementada
- ✅ Módulo Pedidos con lógica completa
- ✅ Relación con productos y usuarios
- ✅ Estados de pedidos

Puntos: 8

#### HU-013: Configuración de Precios
Como administrador  
Quiero configurar precios de comidas  
Para gestionar la carta de precios  

Criterios de Aceptación:
- ✅ Entidad ConfigPreciosComidas
- ✅ Módulo de configuración de precios
- ✅ Servicio de precios de comidas
- ✅ Integración con sistema de comidas

Puntos: 8

Total Sprint 4: 42 puntos

---

## 🏃‍♂️ SPRINT 5 (2 semanas) - Frontend Base y Estructura
Objetivo: Crear la estructura completa del frontend con Ionic/Angular

### 📖 Historias de Usuario Implementadas

#### HU-014: Configuración del Proyecto Frontend
Como desarrollador  
Quiero tener la base del proyecto Angular/Ionic configurada  
Para desarrollar la interfaz de usuario  

Criterios de Aceptación:
- ✅ Proyecto Ionic/Angular inicializado
- ✅ Configuración de proxy para desarrollo
- ✅ Estructura de carpetas organizada
- ✅ Dependencias principales instaladas

Puntos: 5

#### HU-015: Sistema de Rutas y Navegación
Como usuario  
Quiero navegar entre las diferentes secciones según mi rol  
Para acceder a las funcionalidades correspondientes  

Criterios de Aceptación:
- ✅ Rutas principales configuradas (app.routes.ts)
- ✅ Rutas por roles (admin, mesero, cajero, cliente)
- ✅ Guards de autenticación implementados
- ✅ Lazy loading configurado
- ✅ Redirecciones según roles

Puntos: 13

#### HU-016: Servicios del Frontend
Como frontend  
Quiero servicios para comunicarme con el backend  
Para consumir las APIs disponibles  

Criterios de Aceptación:
- ✅ AuthService implementado
- ✅ UsuarioService implementado
- ✅ TiqueteraService implementado
- ✅ MesaService implementado
- ✅ ProductoService implementado
- ✅ CategoriaService implementado
- ✅ OrdenService implementado
- ✅ ComidasService implementado
- ✅ EstadoService implementado
- ✅ ConfigPreciosComidasService implementado
- ✅ OrdenesService implementado
- ✅ UsersService implementado

Puntos: 21

#### HU-017: Interfaces TypeScript
Como desarrollador  
Quiero interfaces tipadas para las entidades  
Para tener un código más robusto y mantenible  

Criterios de Aceptación:
- ✅ Interface Usuario definida
- ✅ Interface Tiquetera definida
- ✅ Interface Mesa definida
- ✅ Interface Producto definida
- ✅ Interface Categoria definida
- ✅ Interface Estado definida
- ✅ Interface Comida definida
- ✅ Interfaces de DTOs

Puntos: 8

Total Sprint 5: 47 puntos

---

## 🏃‍♂️ SPRINT 6 (2 semanas) - Interfaces de Usuario Completas
Objetivo: Implementar todos los componentes y pantallas del sistema

### 📖 Historias de Usuario Implementadas

#### HU-018: Interface de Administrador
Como administrador  
Quiero una interfaz completa para gestionar el sistema  
Para administrar todas las entidades del restaurante  

Criterios de Aceptación:
- ✅ AdminDashboardComponent implementado
- ✅ Gestión de usuarios (crear, editar, listar, detalle)
- ✅ Gestión de mesas (AdminMesasComponent)
- ✅ Gestión de productos (crear, editar, listar, detalle)
- ✅ Gestión de categorías (crear, editar, listar, detalle)
- ✅ Gestión de estados (crear, editar, listar, detalle)
- ✅ Gestión de tiqueteras (crear, editar, listar, detalle)
- ✅ Gestión de comidas (AdminComidasComponent)
- ✅ Gestión de tipos de comida
- ✅ Configuración de precios
- ✅ Sistema de reportes básico
- ✅ Rutas admin.routes.ts completas

Puntos: 34

#### HU-019: Interface de Mesero
Como mesero  
Quiero una interfaz para gestionar mesas y órdenes  
Para atender eficientemente a los clientes  

Criterios de Aceptación:
- ✅ MeseroDashboardComponent implementado
- ✅ Gestión de mesas (MesasPage)
- ✅ Creación de órdenes (OrdenPage)
- ✅ Búsqueda de tiqueteras (BuscarTiqueteraComponent)
- ✅ Pedidos activos (PedidosActivosComponent)
- ✅ Detalle de pedidos (PedidoDetalleComponent)
- ✅ Rutas mesero.routes.ts completas

Puntos: 21

#### HU-020: Interface de Cajero
Como cajero  
Quiero una interfaz para procesar pagos y gestionar tiqueteras  
Para manejar las transacciones del restaurante  

Criterios de Aceptación:
- ✅ CajeroDashboardComponent implementado
- ✅ Búsqueda de tiqueteras (BuscarTiqueteraComponent)
- ✅ Gestión de consumo de tiqueteras (TiqueteraConsumoComponent)
- ✅ Lista de órdenes (ListaOrdenesPage, OrdenesComponent)
- ✅ Detalle de órdenes (OrdenDetallePage)
- ✅ Reporte diario (ReporteDiarioComponent)
- ✅ Gestión de pagos (PagosComponent)
- ✅ Rutas cajero.routes.ts completas

Puntos: 21

#### HU-021: Interface de Cliente
Como cliente  
Quiero consultar mi tiquetera y consumos  
Para controlar mis gastos y saldo  

Criterios de Aceptación:
- ✅ ClienteDashboardComponent implementado
- ✅ Detalle de tiquetera (ClienteTiqueteraDetalleComponent)
- ✅ Historial de tickets (HistorialTicketsComponent)
- ✅ Detalle por día (DetalleDiaComponent)
- ✅ Rutas cliente.routes.ts completas

Puntos: 13

#### HU-022: Sistema de Autenticación Frontend
Como usuario  
Quiero poder autenticarme en la aplicación  
Para acceder según mi rol  

Criterios de Aceptación:
- ✅ LoginPage implementado
- ✅ AuthGuard funcionando
- ✅ Interceptores de autenticación
- ✅ Manejo de tokens JWT
- ✅ Redirección automática por roles

Puntos: 13

Total Sprint 6: 102 puntos

---

## 📊 Resumen Ejecutivo del Proyecto Completado

### Distribución de Puntos por Sprint:
- Sprint 1: 29 puntos (Backend Base)
- Sprint 2: 26 puntos (Entidades Principales)
- Sprint 3: 42 puntos (Sistema de Tiqueteras)
- Sprint 4: 42 puntos (Órdenes y Comidas)
- Sprint 5: 47 puntos (Frontend Base)
- Sprint 6: 102 puntos (Interfaces Completas)

Total: 288 puntos de historia completados

### Arquitectura Implementada:

#### Backend (NestJS + PostgreSQL):
- ✅ Módulo de Autenticación (JWT, Guards, Roles)
- ✅ Módulo de Usuarios
- ✅ Módulo de Mesas
- ✅ Módulo de Productos y Categorías
- ✅ Módulo de Tiqueteras (core del negocio)
- ✅ Módulo de Órdenes y Pedidos
- ✅ Módulo de Comidas y Tipos
- ✅ Módulo de Estados
- ✅ Módulo de Pagos
- ✅ Configuración de Precios
- ✅ Sistema de caché
- ✅ Validaciones y DTOs
- ✅ Documentación Swagger

#### Frontend (Ionic + Angular):
- ✅ Estructura completa de rutas por roles
- ✅ 13 servicios implementados
- ✅ Guards de autenticación
- ✅ Interceptores HTTP
- ✅ Interfaces TypeScript
- ✅ Componentes para todos los roles:
  - **Admin**: 12+ componentes (dashboard, CRUD completo)
  - **Mesero**: 6 componentes (dashboard, mesas, órdenes)
  - **Cajero**: 8 componentes (dashboard, pagos, reportes)
  - **Cliente**: 4 componentes (dashboard, historial)

### Funcionalidades Principales Completadas:
1. **Autenticación y Autorización**: Login JWT, roles, guards
2. **Gestión de Tiqueteras**: CRUD completo, movimientos, saldos
3. **Gestión de Mesas**: Estados, asignación, control
4. **Gestión de Productos**: Catálogo, categorías, precios
5. **Sistema de Órdenes**: Creación, seguimiento, estados
6. **Sistema de Comidas**: Menú, tipos, configuración de precios
7. **Gestión de Usuarios**: Roles, permisos, CRUD
8. **Dashboards por Rol**: Métricas y accesos rápidos
9. **Reportes Básicos**: Ventas, consumos, movimientos

### Tecnologías y Herramientas Utilizadas:
- **Backend**: NestJS, TypeORM, PostgreSQL, JWT, Bcrypt, Class-validator
- **Frontend**: Ionic, Angular 19, RxJS, TypeScript
- **Base de Datos**: PostgreSQL con relaciones complejas
- **Autenticación**: JWT con refresh tokens
- **Validación**: DTOs con class-validator
- **Arquitectura**: Modular, escalable, siguiendo principios SOLID



