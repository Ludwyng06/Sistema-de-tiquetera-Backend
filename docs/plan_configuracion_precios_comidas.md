# Plan de Implementación: Configuración Dinámica de Precios de Comidas Principales

## Objetivo
Permitir que el administrador del restaurante defina el precio base del "completo" y los porcentajes para calcular automáticamente los precios de "bandeja" y "sopa/seco". El sistema debe recalcular los precios de bandeja y sopa/seco cada vez que el admin cambie el precio base o los porcentajes.

---

## Fases del Plan

### 1. **Diseño y creación de la tabla de configuración en la base de datos**
- Crear una tabla para almacenar el precio base y los porcentajes configurables.

### 2. **Implementación de endpoints en el backend**
- Endpoint para obtener la configuración actual.
- Endpoint para actualizar la configuración.

### 3. **Integración en el frontend**
- Formulario en el panel de administración para editar el precio base y los porcentajes.
- Visualización en tiempo real de los precios calculados.

### 4. **Consumo de la configuración en la lógica de ventas**
- Usar los precios calculados al crear órdenes y mostrar precios en el sistema.

---

## Modelo de Datos (SQL)

```sql
CREATE TABLE config_precios_comidas (
    id SERIAL PRIMARY KEY,
    precio_completo NUMERIC(10,2) NOT NULL,
    porcentaje_bandeja NUMERIC(5,2) NOT NULL DEFAULT 60.00, -- Porcentaje del completo
    porcentaje_sopa NUMERIC(5,2) NOT NULL DEFAULT 40.00,    -- Porcentaje del completo
    actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Insertar configuración inicial
INSERT INTO config_precios_comidas (precio_completo, porcentaje_bandeja, porcentaje_sopa)
VALUES (8000, 60.00, 40.00);
```

---

## Endpoints Sugeridos (Backend)

- `GET /config-precios-comidas`  
  Devuelve la configuración actual de precios y porcentajes.

- `PUT /config-precios-comidas`  
  Permite actualizar el precio base y los porcentajes.

**Ejemplo de respuesta:**
```json
{
  "precio_completo": 8000,
  "porcentaje_bandeja": 60.00,
  "porcentaje_sopa": 40.00
}
```

---

## Recomendaciones para el Frontend

- Crear un formulario en el panel de administración con los siguientes campos:
  - Precio completo (editable)
  - Porcentaje bandeja (editable)
  - Porcentaje sopa/seco (editable)
  - Precio bandeja (calculado automáticamente, no editable)
  - Precio sopa/seco (calculado automáticamente, no editable)

- Al cambiar el precio completo o los porcentajes, recalcular y mostrar los precios de bandeja y sopa/seco en tiempo real.

- Validar que la suma de los porcentajes no supere el 100% (opcional, según política del restaurante).

---

## Lógica de Cálculo (Frontend y/o Backend)

```typescript
precioBandeja = Math.round(precioCompleto * (porcentajeBandeja / 100));
precioSopa = Math.round(precioCompleto * (porcentajeSopa / 100));
```

---

## Buenas Prácticas y Notas
- Solo debe existir un registro activo en la tabla de configuración (puedes usar el último por fecha o un flag de activo).
- Proteger los endpoints para que solo usuarios administradores puedan modificar la configuración.
- Registrar la fecha de actualización para auditoría.
- Si en el futuro se agregan más tipos de comida, se pueden añadir más columnas o una tabla relacionada.

---

## Resumen
Este plan permite al restaurante tener control total y flexible sobre los precios de sus comidas principales, automatizando el cálculo y facilitando la gestión desde el panel de administración. 
Resumen de lo que pides
Configuración centralizada:
Ya tienes una pantalla donde el admin define el precio del "completo" y los porcentajes para "bandeja" y "sopa".
Esto se guarda en la tabla config_precios_comidas y se puede consultar vía API.
Cálculo del precio del completo para la tiquetera:
El precio del "completo" para la tiquetera no es fijo, sino que se calcula como:
precio_tiquetera / número_de_tickets
(por ejemplo, $225,000 / 30 días = $7,500 por día).
Los precios de "bandeja" y "sopa" para la tiquetera se calculan usando los porcentajes configurados en la pantalla de precios de comidas.
Aplicación global:
En cualquier parte del sistema donde se muestre o use el precio de un "completo", "bandeja" o "sopa", se debe usar la lógica centralizada:
Si es venta normal: usar el precio y porcentajes de la configuración.
Si es por tiquetera: calcular el precio base dividiendo el valor de la tiquetera entre los tickets, y luego aplicar los porcentajes para bandeja y sopa.
Consideraciones de clientes:
Si un cliente tiene una tiquetera, sus precios diarios se calculan con la lógica de la tiquetera.
Si no, se usan los precios estándar.

Producto: Sistema de gestión de tiqueteras y consumos para restaurantes  
Stack: Ionic + Angular (Frontend) + NestJS + PostgreSQL (Backend)  
Duración: 6 sprints (12 semanas)  
Equipo: 2-3 desarrolladores, 1 product owner  

### Estado Final del Proyecto
- ✅ Backend: 100% completado (NestJS + PostgreSQL + APIs funcionando)
- ✅ Frontend: 95% completado (estructura completa, servicios, rutas, componentes)
- ✅ Sistema completo funcionando con todos los roles implementados

---