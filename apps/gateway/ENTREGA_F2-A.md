# F2-A — Gateway, auth y operaciones

Constructor: Codex (trabajador de Orca). Implementación en `apps/gateway/**` y, por ampliación explícita del orquestador, autenticación interna en `libs/common`, `docker-compose.micro.yml` y `.env.example`; sin cambio de rama ni commits. La calificación y aprobación corresponden al orquestador.

## Archivos

- `src/app.module.ts`, `src/main.ts`: composición y arranque con `CommonModule`, BD `db_auth`, CORS y proxy antes del parser de cuerpos.
- `src/auth/auth.controller.ts`, `auth.service.ts`, `dto/login.dto.ts`, `dto/login-pin.dto.ts`: copia local de login y PIN, más `GET /api/auth/profile` autenticado.
- `src/auth/jwt.guard.ts`, `roles.guard.ts`, `roles.decorator.ts`: reexportaciones de los guards y roles compartidos. `public.decorator.ts`: metadata conservada para las rutas públicas del monolito.
- `src/users/users.controller.ts`, `users.service.ts`, `users.module.ts`, `entities/user.entity.ts`, `dto/create-user.dto.ts`, `dto/update-user.dto.ts`: CRUD, búsquedas y comprobaciones del monolito con las mismas rutas, respuestas y permisos. La entidad no importa entidades de otros dominios.
- `src/proxy/resilience.ts`: round-robin, circuit breaker e IP rate limit.
- `src/proxy/upstreams.service.ts`: health checks, elección del destino de caja, métricas y muestras de latencia.
- `src/proxy/proxy.service.ts`: proxy HTTP/HTTPS por streams, validación de JWT y límites por IP.
- `src/ops/events.service.ts`, `ops.guard.ts`, `ops.controller.ts`, `ops.service.ts`, `chaos.service.ts`: SSE, autorización de admin, topología, invariantes, cola RabbitMQ y Docker Engine.
- Suites Jest: `src/proxy/resilience.spec.ts`, `upstreams.service.spec.ts`, `proxy.service.spec.ts`; `src/ops/chaos.service.spec.ts`, `ops.guard.spec.ts`, `ops.service.spec.ts`.
- Ampliación common: `libs/common/src/internal-token.guard.ts`, `internal-token.guard.spec.ts`, `config.spec.ts` (nuevos); `config.ts`, `common.module.ts`, `index.ts`, `http-client.ts`, `http-client.spec.ts` (actualizados). Variables: `docker-compose.micro.yml`, `.env.example`.

## Decisiones de implementación

- Se conserva la lógica local de `src/auth` y `src/users`; no se importan archivos del monolito. El PIN conserva su comparación en claro y las respuestas de usuarios conservan el PIN, tal como el monolito. `toJSON()` elimina la contraseña.
- El monolito no expone un endpoint de perfil: se agrega `GET /api/auth/profile`, con el objeto de usuario serializado por la entidad. No exige cambios del frontend existente.
- El proxy no utiliza el `HttpClient` compartido para cuerpos de negocio porque ese cliente bufferiza las respuestas. Usa `req.pipe(upstream)` y `upstream.pipe(res)`, con backpressure; los parsers JSON/form se registran exclusivamente en auth, users y ops.
- Preserva método, URL/query, cuerpo y headers de aplicación. Elimina headers hop-by-hop y sus extensiones indicadas por `Connection`; genera/conserva `x-request-id`. Los headers CORS de la respuesta los controla el gateway.
- Presupuesto total del proxy: 2 segundos, incluyendo respuesta, backoff y un segundo intento de GET en otra instancia. Un GET que trae cuerpo no se reintenta. Nunca se repiten escrituras. Si ya se transmitieron headers/cuerpo y ocurre una interrupción, se corta el stream.
- Solo las lecturas GET/HEAD de comidas, productos, categorías, config-precios-comidas, mesas y estados quedan exentas de JWT entre las rutas remotas: eran públicas en el monolito. Las públicas de users conservan sus permisos locales. Los destinos mantienen sus propios RolesGuard.
- Health checks `/health/ready` cada 1 s (timeout 800 ms), sin solapar rondas. Descubrimiento de caja `/meta` cada 500 ms (timeout 400 ms), sin solapar rondas. Solo se enruta al líder sano; empate de líderes en el mismo epoch o regresión de epoch deja de ofrecer un líder. Ausencia de líder: 503 y `Retry-After: 1`.
- El circuit breaker abre con 5 fallos consecutivos o al menos 5 fallos en 10 resultados; el probe de medio abierto se permite después de 5 s y solo admite una petición simultánea. Errores de transporte/5xx/408 cuentan como fallos; cancelaciones del cliente no deciden la salud del circuito.
- Rate limit de ventana de un segundo por `req.ip`/socket, con `RATE_LIMIT_RPS` (200 por defecto); no confía en `X-Forwarded-For` suministrado por el cliente. Expira IPs inactivas. Devuelve 429, `Retry-After` y formato de error con `requestId`.
- `rps` y `p95ms` se calculan con peticiones terminadas en los últimos 10 s, por instancia. RPS = cantidad / 10; p95 = percentil de rango más próximo. Los intentos de proxy alimentan las tres métricas de dominio y las métricas HTTP de common, que no interceptan el middleware.
- `ordenes-cocina` aparece en topología bajo ordenes y en la lista blanca de caos, por la decisión explícita del contrato de detener cocina por separado. Se observa su readiness pero jamás se lo incluye en el round-robin. Su URL usa el hostname Docker `ordenes-cocina` y el puerto de `ORDENES_URL`; sus RPS HTTP de negocio son cero porque no recibe tráfico del proxy.
- La lista de caos es literal e inmutable: gateway, menu-1/2, ordenes, ordenes-cocina, tiqueteras-1/2/3, caja-1/2. Solo acciones kill/stop/start/pause/unpause; compara `x-chaos-token` con `timingSafeEqual` antes de usar el socket Docker. Infraestructura y targets arbitrarios son rechazados.
- RabbitMQ se consulta cada segundo por management API, con credenciales y vhost derivados de `RABBITMQ_URL`: `http://<broker>:15672/api/queues/<vhost>/cocina.pedidos`. Opcionalmente `RABBITMQ_MANAGEMENT_URL` cambia el origen HTTP/HTTPS. No se requiere cambiar compose para la configuración actual. `messages` incluye ready y unacknowledged. Si falla, `healthy=false` y se conserva el último contador conocido (inicialmente 0).
- Invariantes: una réplica sana de tiqueteras, el líder de caja y el API de ordenes. Consulta exclusivamente `/api/internal/invariantes`, con `internal:true` y el request-id del admin; el cliente agrega el token de servicio y elimina Authorization del usuario. Campos faltantes, negativos, inválidos o inaccesibles son `"desconocido"`; solo cuatro ceros conocidos producen `ok=true`.
- SSE usa eventos tipados exactamente como el contrato. Permite query `token` únicamente en events; el resto requiere bearer admin. Cierra el stream al expirar el JWT. `durationMs` mide desde el comienzo del primer sondeo/petición fallido del líder anterior hasta observar el reemplazo; registra también nueva elección del mismo nodo con otro epoch.
- Como cualquier proceso, el gateway no puede entregar una respuesta ni un evento posterior a su propio kill/stop/pause; la caída se observa como desconexión SSE. La acción está permitida por la lista del contrato.

## libs/common e integración

La ampliación del orquestador está implementada: `InternalTokenGuard` se exporta por `@app/common` y se registra/exporta como provider de CommonModule; exige `x-internal-token` exacto mediante `timingSafeEqual`, sin usar JWT de usuario. `HttpClient` recibe MicroConfig por DI y agrega el token solo con `internal:true`, reemplazando overrides de ese header y quitando Authorization de usuario. Conserva el constructor sin argumentos para clientes no internos y falla antes de enviar si una llamada interna no tiene token configurado.

`INTERNAL_TOKEN` es obligatorio al validar cualquiera de los cinco servicios; compose lo exige en el anchor compartido (incluido el worker de cocina) y `.env.example` incluye solo un placeholder. El gateway devuelve 404 a `/api/internal` y sus descendientes antes de CORS/rate limit/JWT/proxy, también para OPTIONS, mayúsculas y segmentos de traversal normalizados. Además elimina `x-internal-token` de los headers del proxy público.

Observaciones para el orquestador:

1. Corrección solicitada tras revisión 9,4: `JwtPayload.sub` usa ahora `string`, conforme al UUID de users. La búsqueda en libs y apps no encontró consumidores adicionales del tipo que requirieran cambios; gateway ya validaba el sub como string. Otras apps no se editaron y su compilación tras este cambio está no verificada.
2. El bootstrap compartido registra el parser global. El gateway tiene un bootstrap propio para conservar streaming; no es necesario cambiar common.
3. Los otros constructores deben mantener los endpoints internos bajo `/api/internal/*` y aplicar `@UseGuards(InternalTokenGuard)`; inyectar HttpClient y usar `internal:true` en sus llamadas internas. El gateway ya usa esa ruta/opción en invariantes, sin fallback a rutas públicas.
4. La BD `db_auth` debe tener las tablas creadas mediante el mecanismo de demo (`DB_SYNC=true`) o esquema/migraciones del orquestador. No se migraron ni sembraron usuarios: el login requiere un usuario existente en esta BD.
5. El broker debe tener la cola durable `cocina.pedidos` y el usuario de AMQP debe poder consultar su vhost en management. Docker requiere el socket y GID que ya declara compose.

## Estado de verificación

**No verificado:** compilación/TypeScript, Jest, lint, arranque de Nest, DI en ejecución, BD, login contra Ionic, proxy con streams reales/cuerpos grandes, métricas servidas, RabbitMQ management, Docker Engine, failover real, SSE en navegador, carga y caos; guard interno y token de servicio en llamadas reales, interpolación del compose actualizado.

No se ejecutaron builds, tests, lint, Docker, migraciones ni instalaciones, conforme al despacho. Solo se leyó código/contrato y se aplicó el formateador local Prettier a los TypeScript editados. Las suites están escritas para que el orquestador verifique round-robin, circuit breaker, cambio de líder, rate limit/429, headers/rutas/404 interno, whitelist/token de caos, autorización SSE, agregación segura de invariantes, guard interno, configuración obligatoria en los cinco servicios y adición selectiva del token por HttpClient.

El constructor editó código de `apps/gateway`; no actuó como orquestador ni calificó su propia entrega.

## Corrección tras revisión 9,4

- `src/proxy/proxy.service.ts`: timer inicializado con `const` para resolver `prefer-const`; `externalInternalPath` decodifica el pathname con `decodeURIComponent` y devuelve true si falla la decodificación (404).
- `src/proxy/proxy.service.spec.ts`: casos 404 para `/api/%69nternal`, `/api/%69nternal/invariantes` y una secuencia UTF-8 inválida `/api/%E0%A4%A`, incluyendo la comprobación del bloqueo de OPTIONS existente.
- `libs/common/src/auth.ts`: `JwtPayload.sub: string`; no se encontraron otros usos tipados de JwtPayload fuera de la propia estrategia en la búsqueda de libs/apps.
- Se aplicó exclusivamente Prettier a los tres TypeScript editados; lint, tests y compilación de esta corrección: **no verificado**, conforme a la regla de que los ejecuta el orquestador. El único error de ESLint informado por el orquestador era el `prefer-const` corregido; no se afirma una nueva ejecución de ESLint ni de builds.
