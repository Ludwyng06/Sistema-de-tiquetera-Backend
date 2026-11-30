# Kit de demostración de sistemas distribuidos

Ejecutar desde la raíz de **backend**, en un despliegue de demostración desechable. Los `.mjs` necesitan Node 22 y usan `fetch` nativo y módulos estándar, sin instalar paquetes. Las cargas `.js` se ejecutan con el binario **k6**, no con Node. El guion lanza una carga a la vez.

Este kit programa contra `docs/microservicios/ARQUITECTURA.md`. Contención y carga mixta tienen mediciones reales en `CONTENCION-DIAGNOSTICO.md`, `G5-CARGA-DIAGNOSTICO.md` y `G5-BIS-DIAGNOSTICO.md`. La aceptación G5-bis usa k6 dentro de la red de Compose, por decisión del orquestador del 2026-11-30. Los escenarios de caos requieren su propia verificación. Los JSON se generan al ejecutar; no se incluyen resultados ficticios.

## Preparación

1. Tener los cinco servicios y las dependencias levantados, con dos cajas sanas, un líder, sus réplicas de menú/tiqueteras y el worker `ordenes-cocina` definido en arquitectura.
2. Tener un administrador existente para aprovisionar los usuarios de prueba. El kit no crea el primer administrador ni eleva permisos.
3. Usar k6 compatible con `??`: recomendado **grafana/k6:0.57.0** en Docker (ejemplos abajo). El MSI antiguo instalado no interpreta esa sintaxis. Para el guion Node, `K6_BIN` requiere un ejecutable k6 compatible en PATH o una ruta al binario.
4. Exportar las credenciales y el token de caos en el entorno. Las cuentas demo de abajo son públicas; no guardar secretos reales ni tokens en git o en los JSON.

Ejemplo PowerShell (credenciales públicas solo demo; sustituir el token de caos):

```powershell
$env:K6_BASE_URL = 'http://localhost:3000/api'
$env:K6_ADMIN_USERNAME = 'isa'
$env:K6_ADMIN_PASSWORD = '12345678'
$env:K6_CAJERO_USERNAME = 'yenser'
$env:K6_CAJERO_PASSWORD = '12345678'
$env:K6_MESERO_USERNAME = 'pepe'
$env:K6_MESERO_PASSWORD = '12345678'
$env:K6_CLIENTE_USERNAME = 'kaiser'
$env:K6_CLIENTE_PASSWORD = '12345678'
$env:K6_LUIS_USERNAME = 'luis'
$env:K6_LUIS_PASSWORD = '12345678'
$env:CHAOS_TOKEN = '<mismo valor que en gateway>'
node infra/demo/sembrar.mjs
```

Para los `.mjs`, `DEMO_ADMIN_TOKEN` puede sustituir al login administrativo. Las cargas k6 siempre hacen login con usuario/contraseña; no usan ese token. Los logins esperan `{ access_token }` y envían `{ username, password }` a `/auth/login`.

Cuentas de demostración (todas con clave `12345678`):

| Usuario | Nombre visible | Rol |
| --- | --- | --- |
| isa | Isa | admin |
| yenser | Yenser | cajero |
| pepe | Pepe | mesero |
| kaiser | Kaiser | cliente |
| luis | Luis | mesero (segundo mesero; no existe rol cocina) |

`ADMIN_BOOTSTRAP_USERNAME=isa` y `ADMIN_BOOTSTRAP_PASSWORD=12345678` crean el primer admin solo si no hay ninguno; el bootstrap no renombra administradores existentes. La siembra deja su nombre visible en Isa. Para migrar una BD demo anterior, autenticar la primera siembra con `DEMO_ADMIN_TOKEN` de un admin existente, o exportar `K6_ADMIN_USERNAME=admin_demo` y `K6_ADMIN_PASSWORD` con su contraseña anterior. Después de sembrar, volver a `K6_ADMIN_USERNAME=isa` y `K6_ADMIN_PASSWORD=12345678`.

La siembra valida los roles antes de modificar cuentas y renombra las anteriores conservando IDs: `admin_demo` → `isa`, `demo_cajero` → `yenser`, `demo_mesero` → `pepe`, `demo_cliente` → `kaiser`. Crea las cuentas faltantes, actualiza nombres visibles, claves y activación de las cinco cuentas demo, y se detiene si encuentra ambas variantes de una cuenta o un rol distinto. No borra usuarios ni cambia roles. Los DTO y el servicio actuales aceptan ocho dígitos sin exigir complejidad; no se modifica la política de contraseñas ni se añaden excepciones al servidor. Los defaults de usuario/clave en `lib.mjs` y `k6/comun.js` pertenecen exclusivamente al kit demo; el servidor recibe sus credenciales por entorno. Las variables K6 permiten otros fixtures; para el conjunto solicitado usar la tabla.

También crea el tipo de comida `DEMO BANDEJA`, dos comidas, los estados canónicos `disponible`, `ocupada`, `reservada`, `pendiente`, dos mesas y una tiquetera de 50 tickets. Reutiliza estados ignorando espacios externos y mayúsculas, y normaliza su nombre al canónico. Las mesas demo 9901/9902 quedan en `disponible`; las demás mesas con estado no canónico pasan a `disponible` solo si no tienen órdenes abiertas o sagas en curso (estados desconocidos se conservan). No borra estados ni órdenes existentes. Usa claves de idempotencia estables y reutiliza lo existente; no recarga una tiquetera consumida. No ejecutar la siembra simultáneamente con cargas, creación de órdenes o cambios de mesas. `resultados/semilla.json` conserva solamente IDs, alias y un cuerpo de orden; nunca JWT ni contraseñas.

Para inspeccionar los estados antiguos de pruebas: `node infra/demo/limpiar-estados.mjs`. Por defecto no borra nada; `--apply` elimina exclusivamente nombres con prefijo exacto `micro-` sin referencias en las listas completas de mesas u órdenes, incluidos snapshots. Conserva los asociados y `DEMO DISPONIBLE`; no borra mesas ni historial para forzar la limpieza. Ejecutar `--apply` únicamente con las pruebas, cargas y escrituras de mesas/órdenes detenidas, ya que la comprobación entre servicios no es una transacción distribuida. Este paso es independiente de la siembra y no se ejecuta automáticamente.

El DTO de tiqueteras actual no tiene campo nombre. **DEMO-CONTENCION** es solo el alias del manifiesto; el nombre visible del cliente dueño es **Kaiser**. La tiquetera se identifica por cliente y saldo inicial 50. Ese cliente debe estar dedicado a la prueba. Para repetir contención, usar otro `K6_CLIENTE_USERNAME` y otra `DEMO_CLIENTE_CEDULA`, sembrar de nuevo y usar la nueva tiquetera; conservar los resultados anteriores. No recargarla: rompería la precondición y la igualdad de consumo puro.

## Carga de 1.000 usuarios

```powershell
$semilla = Get-Content infra/demo/resultados/semilla.json -Raw | ConvertFrom-Json
$env:K6_ORDEN_JSON = $semilla.orden | ConvertTo-Json -Depth 10 -Compress
$env:K6_TIQUETERA_ID = '<tiquetera nueva de 100000 tickets, distinta de DEMO-CONTENCION>'
$env:MSYS_NO_PATHCONV = '1'
docker run --rm --network tiquetera-micro_default --mount "type=bind,source=$($PWD.Path),target=/work" -w /work -e K6_BASE_URL=http://gateway:3000/api -e K6_TIQUETERA_ID -e K6_ORDEN_JSON -e K6_CAJERO_USERNAME -e K6_CAJERO_PASSWORD -e K6_MESERO_USERNAME -e K6_MESERO_PASSWORD -e K6_CLIENTE_USERNAME -e K6_CLIENTE_PASSWORD -e DEMO_RUN_ID grafana/k6:0.57.0 run infra/demo/k6/carga-1000.js
```

La carga mixta no usa automáticamente la tiquetera de contención: reservar sus 50 tickets hasta ese experimento. Aprovisionar otra por API para la carga, con el mismo cliente de prueba; si se quiere verificar también esa wallet, añadirla a `DEMO_TIQUETERA_IDS`.

Escenario `ramping-vus`: rampa de 30 s hasta 1.000, meseta de 60 s y descenso de 15 s. Cada VU recorre un ciclo de diez operaciones: siete lecturas (`comidas`, `productos`, `mesas`, `tiqueteras/:id`), dos órdenes en efectivo y un consumo de un ticket. La mezcla agregada es aproximadamente 70/20/10 al cortar el escenario. Los JWT de cajero, mesero y cliente se obtienen en `setup`; no se hace login por petición. Pausa predeterminada de 1 s entre operaciones, configurable con `K6_SLEEP_SECONDS`.

Umbrales:

- `http_req_failed{tipo:lectura}` < 1 %.
- `http_req_duration{tipo:lectura}` p95 < 800 ms.
- `respuestas_5xx` exactamente 0, incluidas escrituras y preparación.
- `ordenes_confirmadas` al menos 1000 en la corrida completa; `ordenes_inesperadas` exactamente 0. Se cuentan por separado las respuestas 201 CONFIRMADA, 201 PENDIENTE y 429.
- 429 se contabiliza en `respuestas_429`, separado de los fallos HTTP esperados; 409/423 de escritura son conflictos esperados.

El rate limit por IP de arquitectura es 200 RPS: una carga local de 1.000 VUs puede producir muchos 429. El JSON permite mostrar la limitación; pasar estos umbrales por sí solo no prueba que se atendieron todas las operaciones, por eso hay que exponer también las cantidades de 2xx y 429. `K6_ORDEN_JSON` debe ser una orden válida para los datos sembrados. Las claves de idempotencia son distintas por operación, VU y ejecución.

Para reproducir G5-bis usar RATE_LIMIT_RPS=5000 en el gateway, el cuerpo `semilla.json.orden`, wallet inicial de 100000 tickets y `K6_SLEEP_SECONDS=1`. La admisión de órdenes usa `ORDENES_MAX_INFLIGHT=4` por defecto: al ocupar los cuatro trabajos devuelve **429 antes de crear o cobrar**, con Retry-After de 1 s. El gateway limita la cola de transporte de ordenes a 16 solicitudes por origen y la de lecturas a 8; el exceso también devuelve 429. Reintentar una operación con la **misma Idempotency-Key**. Estos rechazos se reportan explícitamente y no equivalen a órdenes completadas.

Una saga cuya ejecución supera 900 ms responde con su estado durable actual, que puede ser `PENDIENTE`; la ejecución conserva su cupo de admisión hasta terminar. El cliente debe consultar `/ordenes/:id` para conocer el desenlace. No contar `PENDIENTE` como confirmación: k6 mantiene el requisito de al menos 1000 respuestas `CONFIRMADA`. El plazo del proxy sigue siendo 2 s, sin reintentos de POST.

Métricas de capacidad: `ordenes_activas`, `ordenes_admision_rechazos_total` en ordenes y `gateway_upstream_queue_rejected_total{service,node}` en gateway. No se deshabilitan health ni circuit breaker: una espera en la cola local no marca caído al servicio, y los errores reales de conexión o respuestas 5xx siguen contando. Una petición conectada que vence sigue siendo un timeout de negocio; readiness verifica las dependencias realmente.

Para recoger una muestra de fases de las órdenes, exportar `K6_PROFILE_ORDERS=1` y pasarla al contenedor k6. Los logs `Request phase timings` de ordenes muestran `saga_prepare`, `saga_connection`, `saga_consumir`, `saga_pagar`, `saga_outbox` y `saga_run`. La carga por defecto crea órdenes en efectivo, por lo que no ejecuta `saga_consumir`; esa fase se midió con una orden canario de tiquetera, según el informe G5. La publicación del outbox corre en `ordenes-cocina`, después del commit; `saga_outbox` mide la persistencia atómica de estado y evento, no el tiempo de consumo de cocina.

## Contención: mil intentos sobre cincuenta tickets

```powershell
$semilla = Get-Content infra/demo/resultados/semilla.json -Raw | ConvertFrom-Json
$env:K6_CONTENCION_ID = $semilla.contencionId
$env:MSYS_NO_PATHCONV = '1'
docker run --rm --network tiquetera-micro_default --mount "type=bind,source=$($PWD.Path),target=/work" -w /work -e K6_BASE_URL=http://gateway:3000/api -e K6_CONTENCION_ID -e K6_CAJERO_USERNAME -e K6_CAJERO_PASSWORD -e DEMO_RUN_ID grafana/k6:0.57.0 run infra/demo/k6/contencion-tiquetera.js
```

`per-vu-iterations`, 1.000 VUs y una iteración por VU: exactamente un intento de consumo por usuario. Cada petición consume un ticket y usa UUID de orden y clave de idempotencia únicos. `setup()` calcula un instante común 10 s después (`K6_BARRIER_MS`); cada VU espera hasta ese instante antes de enviar su petición. La simultaneidad es aproximada y depende del planificador y los recursos del equipo.

La precondición exige saldo inicial y actual de 50. Los criterios de correctitud son **200 == 50, 5xx == 0 y saldo final == 0**; `teardown()` consulta la tiquetera y exige `saldo_final_cero == 1`. La suite exige además **p95 < 1500 ms** para las peticiones etiquetadas `tipo:contencion`, 950 respuestas 409, cero estados inesperados y 1.000 iteraciones. Los 409 pueden ser `SALDO_INSUFICIENTE`, `LOCK_OCUPADO` o `FENCING_RECHAZADO`. Los 429 se cuentan por separado en `respuestas_429`, con threshold `count==0` en esta prueba estricta; no se reintentan peticiones para ocultar rechazos.

La carga Docker sale de una sola IP. Antes de esta demo, subir **RATE_LIMIT_RPS=5000** en el entorno de Compose; el compose ya transmite esa variable al gateway y conserva 200 como valor por defecto. Cambiarla en la terminal de k6 no modifica un gateway existente: hay que recrearlo. Por ejemplo, desde `backend/`, manteniendo las demás variables del stack en `.env`:

```powershell
$env:RATE_LIMIT_RPS = '5000'
docker compose --env-file .env -f docker-compose.micro.yml up -d --no-deps --force-recreate gateway
```

No deshabilitar el rate limit ni cambiar el valor predeterminado de producción. Para restaurar el límite, poner `RATE_LIMIT_RPS=200` y recrear de nuevo el gateway. Esperar su readiness y que descubra las réplicas antes de iniciar carga.

### Ejecutar k6 0.57.0 en Docker (PowerShell)

Desde `backend/`, con las credenciales K6_* exportadas como arriba y una tiquetera nueva de 50 tickets:

```powershell
$env:K6_CONTENCION_ID = '<uuid de tiquetera nueva con 50 tickets>'
$env:K6_BARRIER_MS = '10000'
$env:DEMO_RUN_ID = 'contencion-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
$env:MSYS_NO_PATHCONV = '1'
docker run --rm --network tiquetera-micro_default --mount "type=bind,source=$($PWD.Path),target=/work" -w /work `
  -e K6_BASE_URL=http://gateway:3000/api `
  -e K6_CAJERO_USERNAME -e K6_CAJERO_PASSWORD -e K6_CONTENCION_ID `
  -e K6_BARRIER_MS -e DEMO_RUN_ID `
  grafana/k6:0.57.0 run infra/demo/k6/contencion-tiquetera.js
```

El volumen incluye scripts y la carpeta `infra/demo/resultados/`, donde se escribe el JSON del resumen; `-w /work` conserva las rutas relativas. `gateway:3000` resuelve el gateway real dentro de la red de Compose; no se accede directamente a los servicios de dominio. `localhost` dentro de k6 apuntaría al propio contenedor. Los flags `-e NOMBRE` toman el valor del entorno sin escribir contraseñas literales en el comando.

**Método de aceptación:** los comandos usan `--network tiquetera-micro_default` y `K6_BASE_URL=http://gateway:3000/api`, manteniendo los mismos 1000 VUs, etapas, pausas y thresholds. Para un diagnóstico separado del puerto Windows, retirar `--network tiquetera-micro_default` y sustituir el destino por `http://host.docker.internal:3000/api`. En G5-bis este trayecto falló con 2617 respuestas 5xx y 1073 órdenes inesperadas, de las cuales 803 tuvieron status 0; contención también reprodujo status 0 por `request timeout`. Es una limitación del port-forward/relay de Docker Desktop con poca RAM disponible (se midieron unos 465 MiB libres en Windows). Status 0 indica que el cliente/relay no obtuvo una respuesta HTTP; no es un código de error HTTP del sistema. Los 5xx sí se conservan como fallos de esa corrida. Ver `G5-BIS-DIAGNOSTICO.md`; una corrida interna verde no acredita automáticamente el trayecto por Windows.

Los resúmenes incluyen conteos por estado HTTP, incluido `status:0` para fallos de transporte de k6. `K6_PROFILE_CONTENCION=1` muestrea fases de una de cada veinte peticiones; dejarlo apagado para las corridas de aceptación.

Para la carga mixta, preparar `K6_ORDEN_JSON` y `K6_TIQUETERA_ID` como en la sección anterior:

```powershell
$env:MSYS_NO_PATHCONV = '1'
docker run --rm --network tiquetera-micro_default --mount "type=bind,source=$($PWD.Path),target=/work" -w /work `
  -e K6_BASE_URL=http://gateway:3000/api `
  -e K6_CAJERO_USERNAME -e K6_CAJERO_PASSWORD `
  -e K6_MESERO_USERNAME -e K6_MESERO_PASSWORD `
  -e K6_CLIENTE_USERNAME -e K6_CLIENTE_PASSWORD `
  -e K6_TIQUETERA_ID -e K6_ORDEN_JSON -e K6_SLEEP_SECONDS -e K6_PROFILE_ORDERS -e DEMO_RUN_ID `
  grafana/k6:0.57.0 run infra/demo/k6/carga-1000.js
```

Terminar con `node infra/demo/invariantes.mjs` para verificar conservación. En Node usar `K6_BASE_URL=http://localhost:3000/api`; el override `http://gateway:3000/api` de los ejemplos solo se pasa al contenedor k6.

## Sondeo directo y tiempos por fase

Para aislar el gateway se incluye `directo-tiqueteras.js`, ejecutable dentro de ese contenedor con Node. Usa `INTERNAL_TOKEN` y `K6_ADMIN_USERNAME/PASSWORD` (alternativamente `ADMIN_BOOTSTRAP_USERNAME/PASSWORD`; defaults solo demo `isa`/`12345678`) para crear una tiquetera nueva de 50 tickets para `kaiser` (`K6_CLIENTE_USERNAME` permite otro fixture) y comprobar el saldo final; no imprime JWT ni contraseñas. También admite `TIQUETERA_ID` si apunta a una tiquetera nueva de 50. No reutilizar una ya consumida.

```powershell
docker cp infra/demo/directo-tiqueteras.js gateway:/tmp/directo-tiqueteras.js
docker exec gateway node /tmp/directo-tiqueteras.js
# Otra wallet nueva, con logs detallados de fases en las réplicas:
docker exec -e DIRECT_PROFILE=1 gateway node /tmp/directo-tiqueteras.js
```

Programa 1000 peticiones simultáneamente, con un pool TCP de **8 conexiones por instancia**; las demás esperan en el cliente y **esa espera cuenta en la latencia reportada**. Resuelve cada nombre Docker una sola vez antes del intervalo de carga. La salida indica cliente, sockets, modo DNS, run, wallet, counts, errores, percentiles y saldo. Devuelve código 1 si no se cumplen 50 OK, 950 conflictos, cero errores, saldo 0 y p95 < 800 ms. Los logs por fase están apagados en la corrida de aceptación para evitar su coste; usar `DIRECT_PROFILE=1` para diagnóstico.

`DIRECT_SOCKETS` cambia el límite para comparar configuraciones. Para reproducir el sondeo original con `fetch` y una resolución por conexión:

```powershell
docker exec -e DIRECT_CLIENT=fetch -e DIRECT_DNS=per-request gateway node /tmp/directo-tiqueteras.js
```

Ese modo conserva la tormenta DNS y puede fallar: es una comparación diagnóstica, no un resultado aprobatorio. El código de los servicios conserva los nombres configurados: proxy y `common/HttpClient` usan el mismo helper DNS con coalescencia y TTL de 1 s. El proxy usa 32 sockets por origen y hasta 256 por agente (ocho orígenes configurados), con 8 libres por origen; `common/HttpClient` conserva 8 por origen y hasta 128 por agente. No se amplían los timeouts ni se ocultan los 5xx al circuit breaker. Ante un reset de socket reutilizado, solo un GET sin cuerpo puede repetirse una vez en una conexión nueva, dentro del plazo original. Los cambios de `common` se deben reconstruir en todos los servicios antes de validar la integración completa.

Con `x-phase-timing: 1`, las réplicas escriben `Request phase timings` al finalizar cada respuesta. `before_guard` mide parser/middleware previo al guard, `guard` el guard interno, `preflight` las comprobaciones de admisión, `balance_read` la lectura de saldo, `idempotency_lookup` la respuesta histórica, `lock_wait` la adquisición y `transaction` la transacción completa. Preflight y consultas son subfases que se solapan con la espera del lock; **no sumar sus percentiles**. El tiempo del cliente incluye además cola del pool, DNS/TCP y transporte, que todavía no han llegado a Nest.

## Experimentos de caos

```powershell
node infra/demo/caos.mjs caja-lider
node infra/demo/caos.mjs tiquetera-replica
node infra/demo/caos.mjs menu-replica
node infra/demo/caos.mjs cocina-cola
node infra/demo/caos.mjs restaurar
```

Todos consultan el gateway con JWT admin. Por defecto llaman a `POST /ops/chaos` con `{ action, target }` y header `x-chaos-token`. Añadir `--docker` usa `child_process.spawn('docker', [action, target])` sin shell; sigue usando HTTP para observar resultados. En ese modo los nombres deben coincidir con los contenedores reales y Docker debe estar accesible. No hay fallback automático de HTTP a Docker.

Las operaciones de dominio usan sus roles: login de cajero para el pago de failover y de mesero para las 20 órdenes de cocina. Configurar también esas credenciales al ejecutar caos por separado (`DEMO_CAJERO_TOKEN`/`DEMO_MESERO_TOKEN` son alternativas para Node).

Se sigue la convención de arquitectura: `nodeId` es el nombre del contenedor y se pasa directamente como `target`. La cola se lee de `infra.rabbitmq.colaCocina`. Al terminar cada experimento de falla se consulta `/ops/invariantes` y se exige `ok=true` y los cuatro contadores en cero; la prueba adicional de conservación completa se ejecuta con `invariantes.mjs`. `restaurar --docker` puede iniciar los servicios incluso si no está disponible el login del gateway.

| Experimento | Qué mostrar en la sustentación | Criterio |
| --- | --- | --- |
| `caja-lider` | Descubre un único líder sano y un segundo nodo sano; mata al líder; consulta nuevo líder y prueba pago en paralelo | Otro nodo con epoch mayor y POST `/pagos` 201, ambos en < 5.000 ms desde enviar kill |
| `tiquetera-replica` | Ocho lectores consultan una tiquetera antes, durante y después de matar `tiqueteras-2` | Lecturas 200, réplica superviviente sana, cero 5xx, cero fallos de red/otros estados; 429 aparte |
| `menu-replica` | Lo mismo leyendo comidas y matando `menu-2` | Mismo criterio |
| `cocina-cola` | Cola inicialmente vacía; stop de `ordenes-cocina`; crear 20 órdenes por el gateway; observar al menos 20 pendientes; start de `ordenes-cocina` | 20 creaciones HTTP 201 y cola vuelve a 0 en menos de 30 s desde enviar start |
| `restaurar` | Intenta unpause y start de todos los contenedores de servicios configurados | Al menos una operación aceptada por contenedor; no sustituye verificar readiness |

Los experimentos restauran en `finally` el contenedor que alteran, incluso si falla una comprobación. Un error al restaurar marca la corrida fallida y queda en el JSON; si se interrumpe el proceso abruptamente, ejecutar `restaurar`. Las tablas informan milisegundos, conteos y cumplimiento; código de salida 1 cuando no se cumple el experimento.

`caja-lider` reintenta **el mismo pago con la misma Idempotency-Key**; no crea un cobro distinto por cada sondeo. El pago predeterminado es de 1 peso, en efectivo, con un UUID sintético de orden. Si caja exige una orden existente, proporcionar **antes de correr** `DEMO_PAGO_JSON` con una orden de prueba sin pagar, válida en el servicio. Una orden creada por la saga ya puede estar pagada: no reutilizarla. Un 400/404/409 no se acepta como recuperación; se informa revisar el fixture. Esta dependencia de integración está **no verificado**.

`cocina-cola` sigue el contrato de arquitectura: detiene `ordenes-cocina`, mantiene `ordenes` disponible para crear las 20 órdenes por el gateway, comprueba `colaCocina >= 20`, inicia `ordenes-cocina` y exige cola vacía en menos de 30 s. El tiempo incluye la llamada de start y el sondeo de la cola. Evitar tráfico ajeno mientras se mide el drenaje.

Variables opcionales de caos:

- `DEMO_CONTAINER_MAP_JSON`: mapa de nodeId de caja a nombre de contenedor, por ejemplo `{"caja-1":"proyecto-caja-1"}`.
- `DEMO_CONTAINERS`: lista separada por comas para `restaurar`; valor por defecto: gateway, menu-1, menu-2, ordenes, ordenes-cocina, tiqueteras-1, tiqueteras-2, tiqueteras-3, caja-1, caja-2.
- `DEMO_REPLICA_MS`: tráfico tras matar réplica, 10000 ms por defecto.
- `K6_TIQUETERA_ID`: ID a leer en caos de tiqueteras; si falta usa la del manifiesto.

## Invariantes

```powershell
node infra/demo/invariantes.mjs
# Opcional: lista explícita, permite incluir otras wallets dedicadas a consumo puro
$env:DEMO_TIQUETERA_IDS = '<uuid1>,<uuid2>'
node infra/demo/invariantes.mjs
```

Consulta `/ops/invariantes`: exige `ok=true` y los cuatro contadores en cero. Además, para cada tiquetera de prueba consulta su detalle y `/tiqueteras/:id/movimientos`, suma el **valor absoluto** de cada consumo y exige `sum(abs(consumos)) == saldoInicial - saldoActual`, con saldo no negativo. Acepta `saldoDisponible` como nombre heredado y `monto` como cantidad heredada de tickets, incluyendo el monto negativo almacenado por la API (`-1.00`). Permite una sola carga de apertura que vaya de cero al saldo inicial, registrada por el monolito. Rechaza recargas adicionales, devoluciones o ajustes: esas wallets requieren otra ecuación y no pertenecen a esta prueba de consumo puro.

Sin historial completo, campos numéricos o tipos reconocidos, la comprobación falla. Las listas pueden ser arrays o `{items|data|results: [...]}`; si incluyen `total`, debe coincidir con su longitud, y no deben indicar página siguiente. Si los servicios implementan paginación diferente hay que adaptar la lectura completa antes de considerar válida la evidencia. Ejecutar sin tráfico; una segunda lectura detecta cambios de saldo/versión durante la comprobación. Cualquier fallo devuelve código 1 y un JSON con `ok=false`.

## Guion narrado

```powershell
node infra/demo/demo.mjs --pausa
# Alternativa para las acciones de caos:
node infra/demo/demo.mjs --pausa --docker
```

Encadena siembra → topología → contención → failover de caja → cocina y cola → invariantes. `--pausa` espera Enter antes de cada paso para explicar. Sin ese argumento corre seguido. Se detiene en la primera etapa fallida y guarda resumen; no declara aprobadas etapas pendientes. La carga mixta es una demostración adicional separada para no gastar los 50 tickets antes de contención. Antes del guion verificar el fixture de pago, la disponibilidad de `ordenes-cocina` y el saldo 50 de la wallet.

## Adaptadores de DTO y resultados

Las creaciones de menú/mesas/usuarios y el cuerpo público de órdenes no están detallados en arquitectura: se reutilizan los DTO actuales del monolito. Overrides: `DEMO_TIPOS_PATH`, `DEMO_TIPO_JSON`, `DEMO_ORDEN_JSON`. El cuerpo `DEMO_ORDEN_JSON` se pasa completo, sin mezclar campos, y afecta siembra y caos de cocina; `K6_ORDEN_JSON` es el cuerpo de la carga mixta. `DEMO_ESTADO_JSON` ya no se usa: los nombres canónicos son parte del contrato del frontend. Si cambian los DTO, ajustar estos fixtures o los adaptadores del kit con los constructores dueños; ningún archivo de servicios se modifica aquí.

Todo JSON se guarda en `infra/demo/resultados/`, excluido de git mediante un `.gitignore` local. k6 genera su resumen con sufijo de ejecución (`DEMO_RUN_ID` opcional); Node guarda fecha, métricas y cumplimiento. Se debe ejecutar k6 desde backend para que su salida relativa quede allí. Mantener los archivos de una corrida para la sustentación; el kit no sube ni publica evidencia.

Scripts npm alternativos propuestos al dueño de `package.json` (no agregados por este constructor). Requieren k6 nativo y no sustituyen los comandos Docker de aceptación por la red interna indicados arriba:

```json
{
  "demo:sembrar": "node infra/demo/sembrar.mjs",
  "demo:carga": "k6 run infra/demo/k6/carga-1000.js",
  "demo:contencion": "k6 run infra/demo/k6/contencion-tiquetera.js",
  "demo:caos": "node infra/demo/caos.mjs",
  "demo:invariantes": "node infra/demo/invariantes.mjs",
  "demo": "node infra/demo/demo.mjs"
}
```

Uso futuro: `npm run demo:caos -- caja-lider`, `npm run demo -- --pausa`. Contención y carga mixta cuentan con mediciones reales en los informes citados; esas cifras no verifican automáticamente los escenarios de caos. Los checks finales de Jest y lint corresponden al orquestador.
