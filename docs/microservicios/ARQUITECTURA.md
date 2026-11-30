# Arquitectura de microservicios — Tiquetera (Sistemas Distribuidos)

> Diseño del orquestador (Claude), 2026-11-28. Es el contrato que siguen los constructores. Si algo aquí cambia, lo cambia el orquestador.

## Objetivo de la demo
Mostrar 5 microservicios funcionando, qué hace cada uno y que el sistema **no se cae fácil**:
1. Aguanta **1.000 usuarios simultáneos** (k6) sin errores 5xx.
2. Si muere un nodo, **otro toma el mando** (caja: líder y failover; tiqueteras y menu: réplicas).
3. **Correctitud bajo concurrencia**: 0 saldos negativos de tiquetera, 0 cobros dobles.
4. **Mensajería que no pierde pedidos**: si cocina (consumidor) está caída, los pedidos esperan en la cola.

## Los 5 microservicios
| # | Servicio | Réplicas | Base de datos | Responsabilidad | Concepto que demuestra |
|---|---|---|---|---|---|
| 1 | `gateway` | 1 | `db_auth` | Entrada única, login/PIN/JWT (absorbe auth y users), enrutamiento, panel de operaciones | Balanceo round-robin, health checks activos, circuit breaker por instancia, reintentos con backoff en GET, rate limit (429), autenticación centralizada |
| 2 | `menu` | 2 | `db_menu` | Comidas, productos, categorías, config de precios, mesas, estados | Escalado horizontal sin estado + caché Redis de lecturas |
| 3 | `ordenes` | 1 | `db_ordenes` | Órdenes y pedidos; orquesta la saga; cola de cocina | **Saga orquestada** con compensación; **RabbitMQ** con cola durable `cocina.pedidos` |
| 4 | `tiqueteras` | 3 | `db_tiqueteras` (compartida por las 3 réplicas) | Saldo, carga y consumo de tickets | **Exclusión mutua distribuida**: lock en Redis con TTL + **fencing token**, más UPDATE condicional en Postgres (`saldo >= n AND version = v`) |
| 5 | `caja` | 2 (`caja-1`, `caja-2`) | `db_caja_1`, `db_caja_2` (una por nodo) | Pagos y cierre de caja | **Elección de líder por lease** en Redis + **epoch (fencing)**; **replicación activo-pasivo síncrona** (RPO 0); failover automático |

Infraestructura: Postgres 16 (un contenedor, una BD por servicio), Redis 7, RabbitMQ 3 (management), Prometheus, Grafana. Todo en `docker-compose.micro.yml`.

## Estructura del repo (rama `microservicios` del backend)
```
backend/
  src/                      # monolito actual (se conserva como referencia; proyecto "monolito")
  apps/
    gateway/  menu/  ordenes/  tiqueteras/  caja/
      src/main.ts, src/app.module.ts, ...
      Dockerfile            # (o un Dockerfile común con ARG APP)
  libs/common/src/          # código compartido (ver abajo)
  infra/
    micro/                  # init de Postgres, prometheus.yml de micro, provisioning grafana
    demo/                   # k6 1000 VUs, caos, invariantes
  docker-compose.micro.yml
  nest-cli.json             # modo monorepo: projects monolito + 5 apps + lib common
```
Un único `package.json` en la raíz del backend (monorepo Nest). Dependencias nuevas permitidas: `ioredis`, `amqplib` (+ `@types/amqplib`), `prom-client`.

## libs/common (obligatorio en los 5 servicios)
- `GET /health/live` → 200 `{status:"ok"}`; `GET /health/ready` → 200 solo si la BD (y Redis/Rabbit si los usa) responden; si no, 503.
- `GET /meta` → `{ service, nodeId, role, epoch, version, uptimeSec }`. `role` ∈ `"replica" | "leader" | "follower"`; `epoch` es `null` salvo en caja.
- `GET /metrics` (prom-client): `http_requests_total{service,node,route,status}`, `http_request_duration_seconds` (histograma), más métricas de dominio de cada servicio.
- Interceptor de correlación: lee o genera `x-request-id` y lo propaga en llamadas salientes y en los mensajes de RabbitMQ (header). Logs JSON con `service`, `nodeId`, `requestId`.
- `JwtAuthGuard` + `RolesGuard` + `@Roles()` compartidos: validan el JWT con `JWT_SECRET` (mismo payload que hoy: `sub`, `role`, `username`). Roles: `admin`, `cajero`, `mesero`, `cliente`.
- `HttpClient` interno: timeout (por defecto 2 s), reintentos con backoff exponencial y jitter solo en operaciones idempotentes, header `Idempotency-Key`.
- Idempotencia de escrituras: tabla `idempotency_keys(key PK, response jsonb, created_at)` por servicio; si llega la misma `Idempotency-Key`, se devuelve la respuesta guardada.
- Errores en formato `{ statusCode, error, message, requestId }`.
- Config validada al arrancar (fail-fast) con las variables de cada servicio.

## Enrutamiento del gateway (la app Ionic no cambia sus rutas)
Prefijo global `/api`. Puerto público 3000 (el mismo de hoy).
| Ruta | Destino |
|---|---|
| `/api/auth/*`, `/api/users/*` | gateway (local) |
| `/api/comidas*`, `/api/productos*`, `/api/categorias*`, `/api/config-precios-comidas*`, `/api/mesas*`, `/api/estados*` | `menu` (round-robin entre `MENU_URLS`) |
| `/api/ordenes*`, `/api/pedidos*`, `/api/cocina*` | `ordenes` |
| `/api/tiqueteras*` | `tiqueteras` (round-robin entre `TIQUETERAS_URLS`) |
| `/api/pagos*`, `/api/caja*` | **líder actual** de `caja` (descubierto consultando `/meta` de `CAJA_URLS` cada 500 ms) |
| `/api/ops/*` | gateway (panel de operaciones, ver abajo) |

El gateway valida el JWT antes de reenviar (excepto login y rutas públicas actuales) y reenvía `Authorization`, `x-request-id` e `Idempotency-Key`.
Resiliencia: circuit breaker por instancia (abre con ≥ 50 % de fallos en ventana de 10 peticiones o 5 fallos seguidos; medio abierto a los 5 s); instancias no sanas salen de la rotación; reintento de GET en otra instancia; rate limit por IP (`RATE_LIMIT_RPS`, defecto 200) → 429 con `Retry-After`.

## Comunicación interna entre servicios (decidido 2026-11-28)
- Rutas internas: `/api/internal/*` en cada servicio (quedan bajo el prefijo global `/api`).
- Autenticación servicio a servicio: header `x-internal-token: ${INTERNAL_TOKEN}` validado por `InternalTokenGuard` de `libs/common` (comparación en tiempo constante). Las rutas `/api/internal/*` NO aceptan JWT de usuario y el gateway **nunca** las expone hacia afuera (devuelve 404 a `/api/internal/*` público).
- `HttpClient` de common agrega `x-internal-token` cuando la URL destino es interna (opción `internal: true`).
- Copias locales (denormalización): un servicio puede guardar una copia mínima de datos de otro (p. ej. tiqueteras guarda `{id, nombre}` del cliente). Es aceptado; no se sincronizan cambios posteriores (limitación documentada).
- Rutas internas acordadas (todas con InternalTokenGuard):
  - tiqueteras: `GET /api/internal/tiqueteras/cliente/:id`, `POST /api/internal/tiqueteras/:id/consumir`, `POST /api/internal/tiqueteras/:id/devolver` (misma lógica e Idempotency-Key que las públicas).
  - caja: `POST /api/internal/pagos`, `POST /api/internal/pagos/:id/reembolsar`, `/api/internal/replicar`, `/api/internal/log`, `/api/internal/invariantes`.
  - ordenes: `GET /api/internal/ordenes?mesaId=&estado=`, `GET /api/internal/ordenes/:id`, `GET /api/internal/pedidos/:id`, `/api/internal/invariantes`.
- Proyección para el detalle público de mesa: `ordenes` expone `GET /api/internal/ordenes?mesaId=&estado=` (interno); `menu` la consume con `internal: true` para `GET /mesas/:id`. El mesero se devuelve como `{id, nombre}`.

## Contratos internos clave
### tiqueteras
- `POST /tiqueteras/:id/consumir` body `{ tickets: int>0, ordenId }` + `Idempotency-Key` → 200 `{ tiqueteraId, saldoAnterior, saldoNuevo, fencingToken, movimientoId }`; 409 `SALDO_INSUFICIENTE`; 409 `LOCK_OCUPADO` tras agotar reintentos (decidido 2026-11-29, sustituye el 423 anterior).
- `POST /tiqueteras/:id/devolver` body `{ tickets, ordenId, movimientoOrigenId }` (compensación, idempotente).
- Lock: `SET lock:tiquetera:{id} {nodeId}:{token} NX PX 2000`; `token = INCR fence:tiquetera:{id}`. El UPDATE exige `last_fencing_token < token` y guarda el token: un nodo con lock vencido no puede escribir.
- Métricas: `tiquetera_lock_wait_seconds`, `tiquetera_consumos_total{resultado}`.
- Semántica de saldos: `saldoInicial` NO cambia al recargar (igual que el monolito). Las recargas suman a `total_asignado`. Invariante: `total_asignado − Σconsumos + Σdevoluciones = saldoActual` y `saldoActual ≥ 0`.

### caja
- Elección: cada nodo intenta `SET caja:leader {nodeId} NX PX 3000`; el líder renueva cada 1 s (solo si el valor sigue siendo suyo, con script Lua). Al ganar: `epoch = INCR caja:epoch`.
- Solo el líder acepta escrituras; el seguidor responde 503 `NO_SOY_LIDER` con `leaderHint`.
- Replicación: antes de responder al cliente, el líder envía `POST /internal/replicar` al seguidor con `{ epoch, seq, operacion }`. El seguidor rechaza (409) un epoch menor que el último visto. Si el seguidor no responde, el líder sigue (modo degradado, métrica `caja_replicacion_degradada=1`) y al volver lo pone al día por `seq`.
- `POST /pagos` body `{ ordenId, metodo: "efectivo"|"tiquetera", monto, montoRecibido? }` + `Idempotency-Key` → 201 `{ pagoId, ordenId, monto, vuelto, epoch, seq }`. Un `ordenId` solo puede tener un pago COMPLETADO (unique).
- `POST /pagos/:id/reembolsar` (compensación). `GET /caja/cierre?fecha=` y `POST /caja/cierre`.
- `GET /meta` refleja `role: leader|follower` y `epoch`.

### ordenes (saga)
`POST /ordenes` (cajero/mesero):
1. Crea la orden `PENDIENTE`.
2. Si usa tiquetera: `tiqueteras.consumir` (Idempotency-Key = `orden:{id}:consumo`).
3. `caja.pagar` (Idempotency-Key = `orden:{id}:pago`), vía gateway interno o descubriendo el líder.
4. Pasa a `CONFIRMADA` y publica `orden.confirmada` en el exchange `tiquetera.events` (topic) → cola durable `cocina.pedidos`.
- Si falla el paso 3: compensa con `tiqueteras.devolver` → orden `COMPENSADA`.
- `POST /ordenes/:id/cancelar`: `caja.reembolsar` + `tiqueteras.devolver` → `CANCELADA`.
- Cada transición se guarda en `saga_pasos(orden_id, paso, estado, intento, error, at)`. Al arrancar, reanuda las sagas a medias (recovery).
- Cocina: consumidor del mismo servicio pero en un **contenedor worker aparte** `ordenes-cocina` (misma imagen de `ordenes`, `COCINA_CONSUMER_ENABLED=true`; el contenedor `ordenes` lo tiene en `false`). Así se puede detener cocina sin dejar de crear órdenes. Ack manual, prefetch 10. `GET /cocina/pedidos` lista los pendientes; `POST /cocina/pedidos/:id/listo`.

## Panel de operaciones (gateway `/api/ops`, solo rol admin)
- `GET /api/ops/topology` → `{ services: [{ service, instances: [{ nodeId, url, healthy, role, epoch, circuit: "closed"|"open"|"half-open", rps, p95ms }] }], infra: { postgres, redis, rabbitmq: { healthy, colaCocina: n } } }`.
- `POST /api/ops/chaos` body `{ action: "kill"|"stop"|"start"|"pause"|"unpause", target: "<container>" }` (Docker Engine API por `/var/run/docker.sock`, lista blanca de contenedores de servicios; requiere `CHAOS_TOKEN` en el header `x-chaos-token`).
- `GET /api/ops/invariantes` → `{ tiqueterasNegativas, pagosDuplicados, ordenesSinPago, sagasColgadas, ok: boolean }`.
- `GET /api/ops/events` (SSE): cambios de líder, aperturas de circuito y consumos (para el panel en vivo).
  - Autenticación del SSE: acepta `Authorization: Bearer` **o** el query `?token=<jwt>` (EventSource nativo no manda headers).
  - Cada evento: `event: <type>` y `data: { type, at (ISO), service, nodeId, message, epoch?, durationMs? }`.
  - `type` ∈ `leader_changed` | `instance_down` | `instance_up` | `circuit_opened` | `circuit_closed` | `chaos_action` | `queue_backlog`.
  - Mensaje de ejemplo: `{ type:"leader_changed", service:"caja", nodeId:"caja-2", epoch:4, durationMs:1830, message:"caja-2 es el nuevo líder (epoch 4) en 1,83 s" }`.
- **Convención:** `nodeId` == nombre del contenedor Docker (`gateway`, `menu-1`, `menu-2`, `ordenes`, `tiqueteras-1..3`, `caja-1`, `caja-2`). El `target` de `/api/ops/chaos` es ese mismo `nodeId`.
- Forma de `infra`: `{ postgres: { healthy }, redis: { healthy }, rabbitmq: { healthy, colaCocina } }`.

## Primer administrador (decidido 2026-11-29)
Al arrancar, si `db_auth` no tiene ningún usuario con rol `admin`, el gateway crea uno con `ADMIN_BOOTSTRAP_USERNAME` y `ADMIN_BOOTSTRAP_PASSWORD` (contraseña con bcrypt; log sin la contraseña). Si ya existe un admin, no hace nada. Si faltan las variables, no crea nada y lo avisa en el log. Es idempotente y seguro con varias instancias (advisory lock o unique).

## Variables de entorno principales
`JWT_SECRET`, `INTERNAL_TOKEN`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `REDIS_URL`, `RABBITMQ_URL`, `NODE_ID`, `MENU_URLS`, `TIQUETERAS_URLS`, `CAJA_URLS`, `CAJA_PEER_URL`, `ORDENES_URL`, `RATE_LIMIT_RPS`, `CHAOS_TOKEN`, `DB_SYNC` (TypeORM synchronize solo para la demo).

## Criterios de aceptación globales
- `docker compose -f docker-compose.micro.yml up -d --build` deja todo `healthy`.
- La app Ionic funciona contra el gateway sin cambiar rutas.
- k6 con 1.000 VUs: 0 errores 5xx en lecturas; las escrituras devuelven 2xx/409/429 coherentes.
- Matar `caja-1` (líder) → `caja-2` toma el mando en menos de 5 s; 0 pagos perdidos o duplicados.
- Matar 1 réplica de tiqueteras o de menu durante la carga → el gateway la saca de la rotación y no hay 5xx sostenidos.
- 1.000 consumos concurrentes sobre una tiquetera de 50 tickets → exactamente 50 OK, 0 saldo negativo.
- `cocina` detenido → los pedidos se acumulan en la cola; al volver se procesan todos.
- `/api/ops/invariantes` → `ok: true` al final de cada experimento.
