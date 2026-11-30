# G5 — carga mixta, saga y disponibilidad

Fecha: 2026-11-29. Constructor trabajando solo, sin subagentes. Builds y mediciones autorizados por el orquestador; una carga/build pesado a la vez. No se ejecutaron Jest, lint ni migraciones: esos checks de la versión final quedan **no verificado** por el constructor.

## Diagnóstico medido

El orquestador reportó inicialmente 55211 lecturas sin fallos y p95 244 ms, pero 15419 respuestas 503 y 132 de 504 al crear órdenes, con 235 fallos de readiness de ordenes.

La inspección directa de `pg_stat_activity` encontró **10 conexiones de db_ordenes idle**, cuya última consulta era `pg_try_advisory_lock`, y **10 locks advisory exclusivos concedidos**. Readiness seguía respondiendo 503 después de acabar la carga. Cada saga reservaba un QueryRunner para el lock de sesión y luego solicitaba otra conexión del mismo pool para sus repositorios y transacciones: con el pool completo no podía terminar ninguna saga ni ejecutarse SELECT 1. Es un bloqueo por agotamiento del pool, no una prueba de caída de Postgres.

El helper `diagnostico-ordenes.cjs` permite inspeccionar actividad y locks sin imprimir credenciales:

```powershell
# Desde backend, con gateway levantado:
docker cp infra/demo/diagnostico-ordenes.cjs gateway:/tmp/diagnostico-ordenes.cjs
docker exec gateway node /tmp/diagnostico-ordenes.cjs
```

Tras corregir esa reserva, nueve órdenes canario en efectivo terminaron CONFIRMADAS. Una aislada tardó 150 ms y ocho concurrentes entre 98 y 237 ms. En esa muestra pagar en caja llegó a 122 ms; el commit del outbox estuvo entre 4 y 12 ms. No reapareció el bloqueo de las diez sesiones.

Una primera carga completa todavía falló: 59013 peticiones, 1878 órdenes CONFIRMADAS, 5008 rechazos 429, 6189 respuestas 5xx y p95 de lectura 1374,22 ms. Las fases de órdenes que llegaron al servicio tenían p95 total 329,38 ms y máximo 509,57 ms; no hubo errores de readiness durante esa corrida. El gateway registró 1011 vencimientos de intentos hacia ordenes y 545 hacia tiqueteras, seguidos por 4962 y 1227 respuestas 503 respectivamente. La cola del agente HTTP estaba consumiendo el plazo de 2 s y sus vencimientos se atribuían al upstream, abriendo circuitos y amplificando la falta de capacidad. Evidencia fallida conservada: `resultados/carga-1000-g5-mixed-20261129-151126.json`.

## Cambios

- La saga usa AsyncLocalStorage para que todos sus repositorios y transacciones usen **el mismo manager del QueryRunner que tiene el advisory lock**. La sesión mantiene el lock durante la saga, pero no mantiene una transacción SQL abierta durante llamadas HTTP. Confirmación y outbox siguen en una sola transacción local; consumo, cobro, reembolso y claves idempotentes se conservan.
- Preparar una orden consulta la lista de mesas cacheada para tomar id/número/capacidad. Evita pedir un detalle de mesa que expandía todo su historial de órdenes y llamaba de regreso a ordenes. Las lecturas simultáneas de metadatos se coalescen mientras están en vuelo; no se retienen precios antiguos como una caché local adicional. Los débitos y pagos no se coalescen.
- `ORDENES_MAX_INFLIGHT=6` acota las creaciones simultáneas y deja capacidad para recovery, probes y consultas cortas. El exceso recibe 429 antes de crear la orden o cobrar, con Retry-After de 1 s. Se registran `ordenes_activas` y `ordenes_admision_rechazos_total`. No se aumentó el pool ni se ocultaron fallos de dependencias.
- El gateway acota a **16** la cola de transporte de ordenes por origen. El exceso devuelve 429 antes de enviar. Si vence un trabajo que todavía no tiene socket, se cancela como presión local (429) y no se registra como fallo del servicio. Un timeout de negocio conectado no cambia por sí solo healthy a false: lo verifican las probes. Se mantienen la detección inmediata de fallos TCP, los errores de negocio/infraestructura 5xx, el circuito y el timeout de 2 s. No hay reintentos nuevos de POST.
- `ordenes-cocina` publica el outbox y consume cocina, en su contenedor aparte. El API solo confirma estado + evento durable. El publisher reclama lotes de hasta 100 con **FOR UPDATE SKIP LOCKED**, confirma sus publicaciones y marca el lote enviado dentro de la transacción; procesa hasta diez lotes por tick. La topología Rabbit se afirma una vez por canal. Un fallo conserva los eventos para reintento; una caída tras publicar puede duplicar entrega, que cocina deduplica por PK. No se añadió una segunda réplica de ordenes.
- k6 conserva las etapas 30/60/15 s y 1000 VUs y añade contadores de órdenes CONFIRMADAS, PENDIENTES, 429 e inesperadas. Exige al menos **1000 CONFIRMADAS**, además de cero 5xx y cero órdenes inesperadas, para que una corrida que solo rechace trabajo no pase por verde.

Se agregaron pruebas para la reutilización de conexión, admisión/liberación de capacidad, coalescencia solo de lecturas, rollback de marcas del outbox al fallar una confirmación de un lote, y rechazo de la cola del gateway sin ocupar un probe half-open. No ejecutadas por el constructor.

## Fases de la corrida final

Con `K6_PROFILE_ORDERS=1` se muestreó una parte de los POST. Se guardaron los registros en `resultados/g5-fases-mixta.json`: 134 respuestas 201 y 252 respuestas 429 que alcanzaron el API; los rechazos del gateway no ejecutan fases de saga.

| Fase de órdenes 201 (134 muestras) | p50 ms | p95 ms | Máximo ms |
| --- | ---: | ---: | ---: |
| Total en ordenes | 162,253 | 513,081 | 684,182 |
| Preparar datos/snapshot | 32,507 | 117,356 | 152,479 |
| Tomar conexión de saga | 0,026 | 0,060 | 0,116 |
| Pagar en caja, incluido el paso durable | 90,984 | 454,400 | 629,073 |
| Commit estado + outbox | 7,781 | 13,993 | 26,740 |
| Ejecutar saga completa | 103,569 | 465,075 | 639,383 |

Las fases son anidadas y sus percentiles no se suman. La carga usa `semilla.json.orden`, en efectivo, sin consumo de tiquetera dentro de la saga. Para medir consumir se creó otra orden canario con tiquetera, CONFIRMADA: ID `7afa8dcd-7fbd-4ff1-969d-a28f7b0709d8`, requestId `g5-canary-consumir-1795983590392`. Total 139,163 ms; consumir 17,137 ms; pagar 59,115 ms; commit outbox 4,730 ms. La publicación/consumo de cocina ocurre después del commit y no está incluida en `saga_outbox`.

## Aceptación: carga mixta

`grafana/k6:0.57.0`, misma máquina y stack, RATE_LIMIT_RPS=5000, ORDENES_MAX_INFLIGHT=6, 1000 VUs, rampa 30 s / meseta 60 s / descenso 15 s, pausa 1 s, cuerpo exacto `semilla.json.orden`. Tres usuarios de prueba con sus roles reales. Wallet nueva `4c91f5e1-d144-4196-8760-e8dd0209b21d`, saldo inicial 100000.

Run **g5-queue-20261129-151950**, código de salida **0**, todos los thresholds verdes:

| Medida | Resultado |
| --- | ---: |
| Peticiones (incluye tres logins) | 70402 |
| Iteraciones | 70399 |
| RPS agregados | 663,85 |
| Lecturas HTTP 200 | 49275 |
| Fallos de lectura | 0 |
| p95 lectura | 534,071 ms |
| Respuestas 5xx | **0** |
| Órdenes 201 CONFIRMADA | **2766** |
| Órdenes 201 PENDIENTE | 0 |
| Órdenes inesperadas | 0 |
| Órdenes 429 por capacidad | **11332** |
| Gateway: rechazos por cola de ordenes | 6676 |

Los 11332 rechazos de capacidad se muestran explícitamente: no son órdenes completadas. El ritmo de confirmación fue 26,08 por segundo sobre toda la corrida. La admisión protege los recursos de una sola instancia y el líder de caja; estas cifras no prometen completar todos los POST ofrecidos a cualquier ritmo.

El resto de las operaciones fueron 7026 intentos de consumo: 6981 se aplicaron y la wallet terminó en **93019** (100000 − 6981). No hubo recargas ni devoluciones en esa wallet. Los demás intentos fueron conflictos de dominio; cero 5xx y cero 429 fuera de órdenes. No se hicieron reintentos para alterar los conteos.

Durante esta corrida, los logs de ordenes registraron **0** Dependencies unavailable y los del gateway **0** Proxy upstream/response failed. Se dejó **una** instancia de ordenes y el worker separado. Evidencia: `resultados/carga-1000-g5-queue-20261129-151950.json`.

## Regresión de contención y estado final

Con otra wallet nueva de 50 (`818f42ae-8bee-434f-9721-ae1f7c98a7aa`), run **g5-regresion-repeat-20261129-152538**:

- 1000 VUs, 1000 intentos: **50 HTTP 200, 950 HTTP 409**.
- **0** 5xx, **0** 429, saldo final **0**.
- p95 **1292,505 ms**, todos los thresholds verdes y código de salida **0**.
- Evidencia: `resultados/contencion-tiquetera-g5-regresion-repeat-20261129-152538.json`.

La primera regresión tuvo los mismos conteos correctos pero p95 1520,475 ms, por lo que falló el umbral de 1500. Se conserva en `resultados/contencion-tiquetera-g5-regresion-20261129-152247.json`; se repitió la corrida completa con una wallet nueva, sin cambiar thresholds ni código de tiqueteras. No se presenta esa primera corrida como aprobada.

Después de las cargas y regresiones, `/api/ops/invariantes` devolvió `{tiqueterasNegativas:0,pagosDuplicados:0,ordenesSinPago:0,sagasColgadas:0,ok:true}` y el endpoint interno de ordenes devolvió `outboxPendiente:0`. No se limpiaron datos para obtener esos resultados. Gateway, ordenes y ordenes-cocina se reconstruyeron y quedaron healthy; no se ejecutaron migraciones ni se añadieron réplicas. Falta revisión y Jest/lint del orquestador para aprobar esta entrega.
