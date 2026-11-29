# Plan de Implementación: Sistema de Órdenes Detallado

Este documento describe el plan de construcción para implementar un sistema avanzado de gestión de órdenes, que distingue entre clientes con tiquetera y clientes en efectivo, y permite un detalle granular por cada cliente en una misma orden.

---

## Fase 1: Base de Datos y Estructura ✅

- [x] **1.1. Diseño del Modelo de Datos:** Se definieron las 4 nuevas tablas necesarias: `tipos_comidas`, `comidas`, `orden_clientes`, y `orden_cliente_productos`.
- [x] **1.2. Creación de Tablas:** El usuario ha creado las nuevas tablas en la base de datos siguiendo el modelo definido.
- [x] **1.3. Limpieza de Tablas Existentes:** Se han eliminado las columnas redundantes (`mesa_id`, `mesero_id`) de la tabla `ordenes`, dejando los campos `mesaid` y `meseroid` (ambos de tipo UUID) como las claves foráneas correctas.
- [x] **1.4. Población de Datos Iniciales:** Se han insertado los datos base en `tipos_comidas` (Completo, Bandeja, Sopa) y algunos ejemplos en `comidas`.

### **Esquema de Base de Datos (SQL)**

```sql
-- Tipos de comida
CREATE TABLE tipos_comidas (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(50) NOT NULL,
  descripcion TEXT
);

-- Comidas (Bandejas y Sopas)
CREATE TABLE comidas (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  descripcion TEXT,
  tipo_comida_id INTEGER REFERENCES tipos_comidas(id),
  precio NUMERIC(10,2) NOT NULL
);

-- Detalle de cliente por orden
CREATE TABLE orden_clientes (
  id SERIAL PRIMARY KEY,
  orden_id UUID REFERENCES ordenes(id),
  cliente_id UUID REFERENCES users(id), -- Puede ser NULL si es cliente en efectivo
  nombre_cliente_efectivo VARCHAR(100), -- Solo se llena si es cliente en efectivo
  tipo_comida_id INTEGER REFERENCES tipos_comidas(id),
  comida_bandeja_id INTEGER REFERENCES comidas(id), -- FK a comidas
  comida_sopa_id INTEGER REFERENCES comidas(id)    -- FK a comidas
);

-- Productos adicionales por cliente en una orden
CREATE TABLE orden_cliente_productos (
  id SERIAL PRIMARY KEY,
  orden_cliente_id INTEGER REFERENCES orden_clientes(id),
  producto_id UUID REFERENCES productos(id),
  cantidad INTEGER DEFAULT 1
);
```

---

## Fase 2: Backend (NestJS) ✅

- [x] **2.1. Creación de Entidades y DTOs:** Se han creado las entidades de TypeORM correspondientes a las nuevas tablas y el `CreateOrdenDto` para estandarizar la data que llega desde el frontend.
- [x] **2.2. Lógica de Creación de Órdenes (Servicio):**
    - [x] Implementar el método `crearOrden` en `ordenes.service.ts`.
    - [x] Este método debe:
        1. Crear el registro principal en la tabla `ordenes`.
        2. Iterar sobre los clientes recibidos en el DTO y crear un registro para cada uno en `orden_clientes`.
        3. Iterar sobre los productos adicionales de cada cliente y guardarlos en `orden_cliente_productos`.
- [x] **2.3. Lógica de Cálculo de Totales (Servicio):**
    - [x] Implementar un método `calcularTotalOrden` que se llame después de crear una orden.
    - [x] Debe diferenciar la lógica de cobro:
        - **Cliente con Tiquetera:** Solo suma el precio de los `productos` adicionales.
        - **Cliente en Efectivo:** Suma el precio de la `comida` principal y los `productos` adicionales.
    - [x] Finalmente, debe actualizar el campo `total` en la tabla `ordenes`.
- [x] **2.4. Creación de Endpoints (Controlador):**
    - [x] `POST /ordenes`: Para crear una nueva orden completa.
    - [x] `GET /ordenes`: Para listar todas las órdenes con su estado (vista de cajero/admin).
    - [x] `GET /ordenes/:id`: Para obtener el detalle completo de una orden específica.
    - [x] `PATCH /ordenes/:id/estado`: Para actualizar el estado de una orden (`servida`, `pagada`, etc.).
- [x] **2.5. Endpoints Auxiliares:**
    - [x] `GET /comidas?tipo=bandeja`: Para obtener la lista de bandejas.
    - [x] `GET /comidas?tipo=sopa`: Para obtener la lista de sopas.
    - [x] `GET /productos`: Para el buscador de productos adicionales del frontend.

---

## Fase 3: Frontend (Angular/Ionic) ✅

- [x] **3.1. Creación de Servicios:**
    - [x] Crear un `OrdenesService` en Angular para encapsular las llamadas a la API del backend.
    - [x] Debe incluir métodos como `crearOrden(data)`, `getOrdenes()`, `getOrdenDetalle(id)`, etc.
- [x] **3.2. Página de Creación de Orden (Flujo Principal):**
    - [x] UI para que el mesero seleccione la mesa y el número de clientes.
    - [x] Generar dinámicamente una lista de "slots" de clientes a completar (ej: Cliente 1, Cliente 2...).
    - [x] Cada slot tiene un botón para buscar el tipo de cliente (Tiquetera/Efectivo).
- [x] **3.3. Modal de Selección de Comida y Productos:**
    - [x] Crear un componente de modal reutilizable (`comida-seleccion-modal`).
    - [x] Al lado de cada cliente asignado, un botón "Agregar Comida" abre el modal.
    - [x] El modal permite elegir "Completo", "Bandeja" o "Sopa".
    - [x] Muestra/oculta los `ion-select` de bandeja y sopa según la elección.
    - [x] Implementa un buscador (`ion-searchbar`) para los productos adicionales.
    - [x] Al guardar, el modal emite la selección completa a la página principal.
- [x] **3.4. Resumen de la Orden:**
    - [x] La página principal muestra un resumen de la selección de cada cliente a medida que se completa.
    - [x] Permite editar la selección (volviendo a abrir el modal con los datos precargados).
    - [x] El botón "Crear Orden" solo se habilita cuando todos los clientes asignados tienen su selección hecha.
- [x] **3.5. Página de Listado de Órdenes (Cajero/Admin):**
    - [x] Mostrar una lista de las órdenes obtenidas del endpoint `GET /ordenes`.
    - [x] Usar `ion-chip` o insignias con colores para diferenciar los estados.
- [x] **3.6. Página de Detalle de Orden (Cajero/Admin):**
    - [x] Mostrar toda la información detallada de la orden obtenida de `GET /ordenes/:id`.
    - [x] Presentar un desglose claro por cliente: qué pidió, si es tiquetera o efectivo, y cuánto debe pagar cada uno.
    - [x] Incluir botones para que el cajero pueda cambiar el estado de la orden.

---

## Fase 4: Pruebas y Despliegue

- [ ] **4.1. Pruebas End-to-End:** Realizar pruebas completas del flujo de creación y gestión de órdenes con ambos tipos de cliente.
- [ ] **4.2. Refinamiento de UX/UI:** Ajustar detalles visuales, animaciones y feedback al usuario.
- [ ] **4.3. Documentación Final:** Actualizar este mismo plan con los detalles finales de la implementación.
- [ ] **4.4. Despliegue:** Preparar y desplegar las aplicaciones de backend y frontend.