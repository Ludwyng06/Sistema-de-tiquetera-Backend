# F2-B — entrega del constructor

Fecha: 2026-11-28. Rama conservada: `microservicios`. Sin commits.

## Corrección tras calificación 9,0

- Causa de TS2345: el parámetro `key = randomUUID()` de `cargarSaldo` infería el tipo UUID de plantilla de Node, pero el header del controlador es string. Se declaró `key: string = randomUUID()`; no se usaron casts a any ni se exigió que una Idempotency-Key sea UUID.
- Recargar conserva `saldoInicial`, incrementa `saldoDisponible` y `total_asignado`, y registra la carga. La consulta de invariantes usa `total_asignado + SUM(montos de consumo/devolución)`, equivalente a `total_asignado - consumos + devoluciones`.
- Se agregó una regresión escrita para recarga con clave no UUID, consumo, devolución y detección de un saldo inconsistente; el mock ahora aplica separadamente usados y total_asignado.
- Invariantes usa `InternalTokenGuard`, importado de `@app/common`, sin JWT/roles de usuario.
- Se agregó `src/internal-tiqueteras.controller.ts`, registrado en AppModule: GET `/api/internal/tiqueteras/cliente/:id`, POST `/api/internal/tiqueteras/:id/consumir` y POST `/api/internal/tiqueteras/:id/devolver`. Todos usan InternalTokenGuard y delegan en findByCliente/consumir/devolver del mismo servicio, sin duplicar lock, fencing ni idempotencia.
- El detalle de mesa llama `/api/internal/ordenes?mesaId=` con `{ internal: true }`, sin pasar Authorization; HttpClient de common elimina el JWT y agrega el token interno. El mesero conserva la proyección `{id,nombre}`. Se agregó `apps/menu/src/mesas/mesas.service.spec.ts` para esa llamada.
- Dependencias de common observadas ya presentes al entregar: export `InternalTokenGuard`, su registro en CommonModule, opción `InternalRequest.internal` y supresión de Authorization en HttpClient. No se editó common.
- No verificado por este constructor: compilación, tests, lint y ejecución real; corresponde la nueva revisión al orquestador. La compilación de menú informada por el orquestador pertenece a la entrega anterior.

## Archivos

- `apps/tiqueteras/src/app.module.ts`: registro de entidades, controladores, servicio y lock; exige Redis habilitado.
- `apps/tiqueteras/src/tiqueteras.controller.ts`: rutas heredadas y devolución; consumo con cuerpo `tickets` devuelve el contrato, con `monto` conserva el cuerpo de tiquetera heredado.
- `apps/tiqueteras/src/tiqueteras.service.ts`: lecturas, creación atómica con movimiento inicial, carga, consumo, devolución, edición, eliminación, idempotencia e invariantes.
- `apps/tiqueteras/src/tiquetera-lock.ts`: adquisición Redis, fencing, liberación Lua, plazo de 1,5 s, backoff/jitter y métricas.
- `apps/tiqueteras/src/invariantes.controller.ts`: `GET /api/internal/invariantes`, InternalTokenGuard (el prefijo `/api` viene de common).
- `apps/tiqueteras/src/entities/*`: entidades copiadas y adaptadas para la BD independiente, fencing, versión, orden y origen de devolución.
- `apps/tiqueteras/src/dto/*`: DTO heredados y DTO compatible de movimientos.
- `apps/tiqueteras/src/tiqueteras.service.spec.ts`: pruebas escritas de 50 consumos concurrentes sobre 10 tickets, token viejo, replay de clave, exceso de devolución, replay por origen y liberación ajena.
- `apps/menu/src/{comidas,productos,categorias,config-precios-comidas,mesas,estados}/**`: copia local del monolito con guards de common, módulos y entidades locales; se quitó la caché TypeORM para evitar lecturas obsoletas después de invalidar Redis.
- `apps/menu/src/common/services/precios-comida.service.ts`: copia local del cálculo corregido del monolito.
- `apps/menu/src/app.module.ts`, `menu-cache.ts`, `menu-persistence.ts`: registro de dominios, caché Redis y repositorios ligados al manager transaccional por AsyncLocalStorage.
- `apps/menu/src/menu-cache.spec.ts`: pruebas escritas de MISS/HIT/TTL, invalidación entre dos réplicas y lectura en curso durante invalidación.

## Decisiones de implementación para revisión

- `INCR fence:tiquetera:{id}` se ejecuta dentro de Lua y se devuelve con GET como string para no perder precisión de bigint en JavaScript; el SET usa propietario `nodeId:token`, NX y PX 2000.
- La espera de adquisición tiene deadline incluso si un comando Redis tarda; un SET que responda tarde solo se libera, nunca ejecuta una escritura.
- El movimiento, el UPDATE con `saldo_disponible >= n`, `last_fencing_token < token`, `version = v`, y la fila de idempotencia usan el mismo EntityManager/transacción.
- Cada origen admite una sola devolución; reintentar con otra clave devuelve el mismo movimiento si orden/cantidad coinciden. Una devolución parcial es posible, pero no admite otra devolución distinta sobre ese origen.
- Las recargas conservan `saldoInicial` y aumentan `total_asignado`. Invariantes usa `total_asignado - consumos + devoluciones = saldoDisponible`, conforme a la decisión del orquestador.
- Editar `saldoInicial` por PATCH se rechaza: hay que usar cargar para mantener el historial consistente.
- Las claves son obligatorias en consumir/devolver con el cuerpo del contrato; las rutas heredadas admiten falta de clave para conservar compatibilidad. Crear/editar/eliminar y escrituras de menú usan idempotencia si reciben la cabecera.
- Se conservan los guards de menú. Consumir/devolver permiten también mesero para la saga de órdenes; los demás roles de tiqueteras conservan los del monolito.
- El cliente de una tiquetera es una copia JSON tomada de gateway al crearla/cambiar de titular; se eliminan contrasena/password. Las lecturas y búsqueda por nombre/PIN son locales, no consultan db_auth. Cambios posteriores de nombre/PIN del usuario no se sincronizan todavía.
- Menú usa generación Redis `menu:generation` y valores `menu:{generación}:{principal}:{ruta+query}` con TTL 30 s. Invalidación antes y después de escribir, después del commit cuando hay idempotencia. Las lecturas antiguas en curso solo pueden llenar generaciones antiguas.
- Las respuestas que dependen de relaciones HTTP están separadas por hash de Authorization en caché. No se almacenan tokens en claves.
- Menú con Idempotency-Key usa los repositorios de su transacción mediante AsyncLocalStorage; la fila de clave y cambios del dominio se confirman juntos.
- `GATEWAY_URL` opcional, defecto `http://gateway:3000`. `ORDENES_URL` opcional en menú, defecto `http://ordenes:3000`.

## Integración tras las decisiones del orquestador

1. El detalle público de mesa consume la proyección interna de órdenes acordada, autenticada por INTERNAL_TOKEN; su ejecución conjunta con ordenes está no verificado.
2. Se conserva la copia local de cliente aceptada por el orquestador; los cambios posteriores de datos en gateway no se sincronizan.
3. Gateway/ops debe llamar `/api/internal/invariantes` con `{ internal: true }`. La saga debe consumir las nuevas rutas internas con el mismo mecanismo y las claves de idempotencia de cada paso.

## Necesidades de libs/common (no editado)

- No se necesita un cambio de common para locks, métricas, caché o idempotencia: se usaron REDIS_CLIENT, MetricsService, IdempotencyService, HttpClient, guards, configuración y bootstrap existentes.
- Se depende de `InternalTokenGuard` y de `HttpClient` con opción `internal: true`, implementados por el constructor #1; ambos ya estaban presentes al revisar los archivos antes de cerrar esta corrección.
- Todas las rutas internas quedan bajo `/api/internal/*`, tal como fija el contrato actualizado; no se requieren exclusiones adicionales de prefijo.

## Verificación

**No verificado:** compilación, tsc, Jest, lint, esquema real Postgres, Redis real, arranque Nest, Docker, pruebas HTTP/Ionic, concurrencia real, failover y carga. No se ejecutó ninguno de esos comandos ni npm install, siguiendo la prohibición de la tarea.

Se leyó el código y se aplicó formato Prettier exclusivamente a los dos directorios permitidos. Las pruebas descritas están escritas, no ejecutadas. No se editaron `src/**`, `libs/common/**`, configuración raíz, bitácora ni ramas.

Calificación y aprobación: pendientes del orquestador. El constructor no se autoaprueba.
