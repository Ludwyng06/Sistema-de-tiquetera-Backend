# Documentación de la API - Tiquetera Restaurant App

## Descripción General
API RESTful para la gestión de tiqueteras y pedidos en restaurantes.

## Autenticación
La API utiliza JWT (JSON Web Tokens) para la autenticación.

## Endpoints

### Autenticación
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `POST /api/auth/logout`

### Usuarios
- `GET /api/users`
- `POST /api/users`
- `GET /api/users/:id`
- `PUT /api/users/:id`
- `DELETE /api/users/:id`

### Mesas
- `GET /api/mesas`
- `POST /api/mesas`
- `GET /api/mesas/:id`
- `PUT /api/mesas/:id`
- `DELETE /api/mesas/:id`
- `GET /api/mesas/:id/ordenes`

### Tiqueteras
- `GET /api/tiqueteras`
- `POST /api/tiqueteras`
- `GET /api/tiqueteras/:id`
- `PUT /api/tiqueteras/:id`
- `GET /api/tiqueteras/cliente/:id`

### Órdenes
- `GET /api/ordenes`
- `POST /api/ordenes`
- `GET /api/ordenes/:id`
- `PUT /api/ordenes/:id`
- `GET /api/ordenes/mesa/:id`
- `GET /api/ordenes/pendientes`

### Pedidos
- `GET /api/pedidos`
- `POST /api/pedidos`
- `GET /api/pedidos/:id`
- `PUT /api/pedidos/:id`
- `GET /api/pedidos/orden/:id`

### Productos
- `GET /api/productos`
- `POST /api/productos`
- `GET /api/productos/:id`
- `PUT /api/productos/:id`
- `DELETE /api/productos/:id`
- `GET /api/productos/categoria/:id`

### Caja
- `GET /api/caja/pendientes`
- `POST /api/caja/pago`
- `POST /api/caja/cierre`
- `GET /api/caja/reportes/diario` 