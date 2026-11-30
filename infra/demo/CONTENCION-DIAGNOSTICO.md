# Diagnóstico de contención — 2026-11-29

## Evidencia leída del stack existente

No se ejecutaron cargas nuevas, builds, lint ni tests. Se leyeron logs Docker y métricas del gateway por su `/metrics` local:

- `gateway_upstream_requests_total`: tiqueteras-1 tiene 11 intentos `504`, tiqueteras-2 tiene 10 y tiqueteras-3 tiene 9; total 30.
- `http_requests_total` del gateway: 30 respuestas públicas `503` en `/api/tiqueteras/*`.
- No aparecieron errores en los logs de las tres réplicas consultados desde `2026-11-29T18:52:00Z`.

Estos contadores son acumulativos de varias corridas: identifican timeouts del proxy, pero no permiten atribuir individualmente los 28 errores de la corrida reportada. No hay evidencia de que esos 28 fueran errores Redis o fencing. Un timeout de intento se registra internamente como 504 y, si no hay respuesta reenviable, el proxy termina con 503. Los nuevos logs permitirán distinguir `upstream_timeout`, `upstream_transport_error`, `upstream_stream_error`, `upstream_response` y errores generados por el gateway, con servicio, instancia, status, ruta, requestId y duración. No incluyen JWT, cuerpos ni query strings.

## Causa identificada en el código y corrección

`TiqueterasService.mutate` abría una transacción de idempotencia **antes** de esperar hasta 1500 ms por el lock Redis. Cada espera ocupaba una conexión del pool Postgres; las peticiones en cola para obtener conexión aún no habían empezado su plazo de adquisición de Redis y podían superar el plazo global de 2000 ms del proxy. Además, el lock se liberaba antes del commit de esa transacción, permitiendo a otro poseedor esperar por una fila todavía bloqueada en Postgres.

Ahora se adquiere el lock Redis antes de abrir la transacción; se mantiene durante el commit de movimiento y respuesta idempotente, y se libera después. Las esperas de contención no reservan conexiones Postgres. Se conservan el UPDATE condicional, versionado y fencing. `LOCK_OCUPADO` responde 409; `FENCING_RECHAZADO` ya era 409. Un fallo al liberar el lock se registra y se deja vencer por TTL, sin convertir un débito ya confirmado en 500. Errores reales de infraestructura durante adquisición/escritura siguen siendo fallos: no se disfrazan como saldo insuficiente.

## Nueva verificación pendiente

El orquestador debe reconstruir gateway y las tres réplicas de tiqueteras, ejecutar pruebas unitarias y repetir la contención con una tiquetera nueva de 50 tickets y `RATE_LIMIT_RPS=5000` en el gateway recreado. Los criterios son 50 respuestas 200, cero 5xx y saldo final cero; el script exige también 950 conflictos 409, cero 429 y 1000 iteraciones. Los rechazos 429 se cuentan aparte y no se reintentan. El saldo final se comprueba en `teardown`, además de la verificación posterior de conservación, que ahora suma valores absolutos de consumos almacenados como `-1.00`.

Tests agregados: adquisición antes de transacción y liberación después del commit; agotamiento del plazo de lock devuelve 409 sin débito; un fallo Redis de limpieza conserva una respuesta ya confirmada. Se conservan las pruebas anteriores de fencing, idempotencia y concurrencia. Resultado de estas pruebas y de la nueva carga: **no verificado**.

El contrato de arquitectura ya refleja 409 para LOCK_OCUPADO.

## Segunda corrección tras la carga de 1000 VUs

El orquestador reportó que el primer ajuste pasa Jest (41/41) y lint, pero la carga con RATE_LIMIT_RPS=5000 todavía produjo 50 éxitos, saldo cero, 323 conflictos y 501 respuestas 5xx, con p95 de 2,9 s. Por tanto, mover la transacción fuera de la espera no bastó para cumplir el criterio de rendimiento.

Esta revisión incorpora una observación previa de `id` y `saldoDisponible` por lectura sin bloqueo. Las consultas simultáneas sobre la misma wallet comparten la promesa de lectura por réplica, sin conservar el resultado como caché. Si no alcanza el saldo, se consulta únicamente la respuesta idempotente de esa clave antes de rechazar: los débitos ya confirmados siguen pudiendo repetirse sin otro consumo, aunque hayan agotado el saldo. Una observación estancada se limita a 200 ms y termina con 409 LOCK_OCUPADO; no continúa hacia una escritura cuando finalmente responde.

La adquisición del lock espera como máximo 600 ms antes de devolver 409 LOCK_OCUPADO. Los presupuestos previos a la transacción suman 800 ms (lectura previa + adquisición), con margen respecto de 1000 ms; dependen de que el event loop pueda ejecutar los timers. Antes de reintentar la adquisición se repite la observación de saldo, compartida entre lectores simultáneos, dentro del mismo plazo de 600 ms: al agotarse la tiquetera las peticiones ya en espera dejan de competir por Redis. Se combina comprobar lock, incrementar fencing y asignar propietario/TTL en un solo Lua; los perdedores no incrementan el contador ni generan dos rondas Redis por intento. Una adquisición tardía se libera sin ejecutar el débito. La transacción de escritura sigue abriéndose solo después del lock y conserva el UPDATE condicional con fencing como verificación definitiva. La lectura rápida no autoriza ningún débito por sí sola.

Se agregó el threshold `http_req_duration{tipo:contencion}: p(95)<1500` y cobertura de rechazo sin lock, repetición idempotente con saldo cero, lectura estancada, deadline de 600 ms y liberación de adquisición tardía. No se modificaron proxy, timeout de 2000 ms ni circuit breaker: los conflictos 409 ya no cuentan como fallos y los timeouts reales siguen contándose. Nuevos tests, build, lint y repetición de la carga: **no verificado**, pendientes del orquestador.

## Tercera investigación: DNS antes de llegar a Nest

Mediciones del constructor dentro del contenedor gateway, una carga a la vez, sobre el stack existente anterior a esta tercera revisión:

| Prueba, 1000 operaciones simultáneas | Resultado | p50 ms | p95 ms | Total ms |
| --- | --- | ---: | ---: | ---: |
| `fetch` contra `/health/live` por nombre de Docker | 988 HTTP 200, 12 errores | 5226 | 9982 | 10536 |
| Solo `dns.lookup` de los tres nombres, sin HTTP ni BD | 1000 resoluciones | 5282 | 10068 | 10589 |
| `fetch` health con cada nombre resuelto una sola vez | 1000 HTTP 200, 0 errores | 815 | 968 | 1216 |
| `fetch` consumo directo con nombres resueltos una sola vez | 50 HTTP 200, 950 HTTP 409, 0 errores | 1088 | 1161 | 1332 |
| `http.request` consumo directo, 1024 sockets por origen, nombres resueltos una vez | 50 HTTP 200, 950 HTTP 409, saldo 0, 0 errores | 1224,80 | 1264,86 | 1354,85 |

La primera fila reproduce los 5–10 s incluso en health, que no consulta Redis ni Postgres. La segunda reproduce esa distribución sin llegar al servidor HTTP. Por tanto, la resolución repetida de nombres Docker es una causa demostrada de la demora del sondeo original y también afecta a cada socket nuevo del proxy. Las mediciones con IP eliminan esa demora y los errores, pero **todavía no cumplen p95 < 800 ms**; no se declara alcanzado el criterio.

La última corrida tiene run `0c987638-88a4-4803-b2bd-0880bc7198f0` y wallet `440dff87-1075-4bd5-917b-6784cfb93523`. Sus p95 acumulados desde el inicio por petición fueron: entrega de socket 268,05 ms, TCP conectado 388,99 ms, headers 1264,77 ms. No se limita la concurrencia del cliente: se crean las 1000 promesas y peticiones a la vez, con máximo de 1024 sockets por origen. El script permite restaurar el cliente fetch y la resolución por petición para comparar; los modos no se mezclan al reportar resultados.

Se agregó al proxy una caché DNS compartida por sus agentes HTTP y HTTPS, con coalescencia de resoluciones simultáneas, TTL de 1 s, sin cachear fallos, respetando la familia solicitada y el formato `all`. No se amplían timeouts ni se excluyen errores del circuit breaker. Los nombres de servicios se conservan, y la resolución se renueva tras el TTL para admitir cambios de IP.

La instrumentación optativa por header `x-phase-timing: 1` registra al finalizar cada respuesta: tiempo desde ingreso Express, fase anterior al guard (incluye parser/middleware), guard interno, observación de saldo, preflight, consulta idempotente, espera de lock y transacción. Las duraciones de preflight/lock se solapan por diseño y no deben sumarse; las fases no ejecutadas no aparecen. Las peticiones normales no generan estos logs. Falta reconstruir/recrear gateway y tiqueteras con estos cambios para medir las fases y la mejora de k6; el constructor no ejecutó builds, tests ni lint.

## Cierre medido de esta tarea

El orquestador autorizó expresamente al constructor a reconstruir los cuatro contenedores. Se reconstruyeron gateway y tiqueteras-1..3 con el env del orquestador y RATE_LIMIT_RPS=5000, un comando pesado a la vez; el último build terminó correctamente y los cuatro quedaron healthy. No se ejecutaron Jest ni lint por el constructor; los checks de la versión final quedan al orquestador (el 85/85 y lint limpio comunicado por él fue anterior a los últimos cambios).

### Configuración final y corrección de las consultas

- `common/HttpClient` usa transporte `node:http`/`node:https` con keepAlive y comparte el helper de caché DNS con el proxy. Ambos agentes limitan a **8 sockets por origen**, **128 por agente** y **8 libres por origen**. Respetan host y TLS; el token interno, JWT, idempotencia, cancelación y política de reintentos siguen en HttpClient. Se agregaron pruebas de transporte real local, cancelación, límite de conexiones y caché DNS; las de retries ahora simulan el transporte, no el `fetch` global.
- Cuando el saldo no alcanza, las réplicas comparten una instantánea de las respuestas idempotentes confirmadas para esa wallet y **esa versión observada en Postgres**. El límite es 32 wallets y 1000 respuestas por instantánea, con TTL de 1 s. Un débito nuevo o recarga/devolución cambia la versión y obliga a refrescar; una clave completada sigue devolviendo su respuesta incluso con saldo 0. Se sigue leyendo saldo/versión y se conserva el UPDATE condicional; esta caché no autoriza débitos.
- Los historiales de más de 1000 claves usan consultas exactas `IN` agrupadas durante 1 ms para evitar reservar una conexión por rechazo. No se guarda ausencia de claves indefinidamente ni se materializan historiales sin límite. Hay pruebas de rechazo sin Redis, replay con saldo agotado e invalidación tras recarga y nuevo débito.
- La espera del lock sigue limitada a 600 ms; el backoff tiene jitter y tope de 20 ms para reducir intervalos ociosos del lock bajo el pool limitado. No se ampliaron los timeouts de 2 s del proxy ni se excluyeron errores del circuit breaker.

### Fases del sondeo instrumentado

Run `204b542a-81e9-4b5a-ab55-6782a8357ea2`, wallet `303af3d9-5b61-47a8-b802-f140db07e236`: 50 OK, 950 conflictos, cero errores y saldo 0, con logging de fases activado. Se conservaron los 1000 registros en `resultados/fases-dns-pool8-profile.json` (ignorado por git). El p95 del cliente fue 836,61 ms en esa corrida de diagnóstico: **no pasó** el umbral directo de 800 ms; no se presenta como aceptación.

| Fase | Peticiones que ejecutaron la fase | p50 ms | p95 ms |
| --- | ---: | ---: | ---: |
| Total dentro de Express | 1000 | 3,992 | 54,751 |
| Parser/middleware antes del guard | 1000 | 0,180 | 0,452 |
| Guard interno | 1000 | 0,008 | 0,019 |
| Preflight acumulado | 1000 | 1,861 | 9,325 |
| Lectura de saldo | 1000 | 1,696 | 8,281 |
| Consulta/replay idempotente | 950 | 0,012 | 0,110 |
| Espera del lock | 73 | 121 | 435 |
| Transacción | 50 | 6,682 | 12,768 |

Estos percentiles corresponden a poblaciones distintas y fases anidadas; no se suman. El coste antes de Nest incluye cola del pool TCP y transporte del generador; no debe atribuirse todo el tiempo del cliente a consultas Postgres. La consulta idempotente pasó de p95 41,26 ms (899 consultas individuales medidas en una configuración anterior) a p95 0,110 ms en este sondeo, sin omitir replay.

### Aceptación directa y k6

| Corrida final | 200 | 409 | Errores/inesperados | 5xx | Saldo | p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Directo, `b6f35a05-363b-4978-8e0e-b228d282922c` | 50 | 950 | 0 | 0 | 0 | **727,20 ms** |
| k6, `dns-pool8-repeticion-20261129-144629` | 50 | 950 | 0 | 0 | 0 | **1363,88 ms** |

El sondeo directo final usa `node:http`, 1000 solicitudes programadas a la vez, pool de 8 conexiones por instancia y DNS resuelto una vez; **incluye la cola de ese pool en cada duración**. No representa 1000 sockets abiertos a la vez. Header de profiling apagado, como en el sondeo original. Wallet `f71fe728-719a-433c-b8e0-d02502c1e90a`, p50 600,23 ms, máximo 750,82 ms, `ok:true`, código de salida 0. Evidencia: `resultados/directo-dns-pool8-final.json`.

La carga k6 usó `grafana/k6:0.57.0`, 1000 VUs y una iteración por VU a través del puerto público del gateway (`host.docker.internal:3000`), con un cajero de prueba real y wallet nueva `df160f58-dae3-499e-bb3b-86f684308dcd`. Cumplió **todos** los thresholds y salió con código 0: 50 éxitos, 950 conflictos, cero 5xx, cero 429, cero estados inesperados, 1000 iteraciones y saldo final 0. p95 1363,87787075 ms, máximo 1443,487569 ms. Evidencia: `resultados/contencion-tiquetera-dns-pool8-repeticion-20261129-144629.json`.

Se conservan también corridas intermedias que no pasaron: con pool 16 el p95 de k6 fue 1616,99 ms; con pool 4 fue 1562,94 ms; la primera con pool 8 dio 50/949, cero 5xx y un timeout del cliente, aunque su p95 fue 1326,32 ms. No se reintentó ese consumo ni se ocultó el fallo: se repitió toda la corrida con otra wallet y quedó el JSON anterior en `resultados/contencion-tiquetera-dns-pool8-20261129-144458.json`. Las cifras son mediciones de estas corridas, no una garantía para todas las condiciones de la máquina.

Después de las cargas, `/api/ops/invariantes` devolvió HTTP 200 con `{tiqueterasNegativas:0,pagosDuplicados:0,ordenesSinPago:0,sagasColgadas:0,ok:true}`. Los artefactos de resultados no contienen credenciales. Pendiente del orquestador: revisión de código, Jest/lint de la versión final y reconstrucción de los demás servicios que incorporen `common` antes de certificar la integración completa.
