# Kit de demostración de sistemas distribuidos

Ejecutar desde la raíz de **backend**, en un despliegue de demostración desechable. Los `.mjs` necesitan Node 22 y usan `fetch` nativo y módulos estándar, sin instalar paquetes. Las cargas `.js` se ejecutan con el binario **k6**, no con Node. El guion lanza una carga a la vez.

Este kit programa contra `docs/microservicios/ARQUITECTURA.md`. Los servicios todavía están en construcción: ejecución, compatibilidad final de DTO, resultados, tiempos, cargas y Docker están **no verificado**. Los JSON se generan al ejecutar; no se incluyen resultados ficticios.

## Preparación

1. Tener los cinco servicios y las dependencias levantados, con dos cajas sanas, un líder, sus réplicas de menú/tiqueteras y el worker `ordenes-cocina` definido en arquitectura.
2. Tener un administrador existente para aprovisionar los usuarios de prueba. El kit no crea el primer administrador ni eleva permisos.
3. Instalar k6 en PATH (o configurar `K6_BIN` con la ruta del ejecutable para el guion).
4. Exportar las credenciales y el token de caos en el entorno. No guardarlos en git ni en los JSON.

Ejemplo PowerShell (sustituir los valores entre ángulos):

```powershell
$env:K6_BASE_URL = 'http://localhost:3000/api'
$env:K6_ADMIN_USERNAME = '<administrador existente>'
$env:K6_ADMIN_PASSWORD = '<secreto>'
$env:K6_CAJERO_USERNAME = 'demo_cajero'
$env:K6_CAJERO_PASSWORD = '<secreto de prueba>'
$env:K6_MESERO_USERNAME = 'demo_mesero'
$env:K6_MESERO_PASSWORD = '<secreto de prueba>'
$env:K6_CLIENTE_USERNAME = 'demo_cliente'
$env:K6_CLIENTE_PASSWORD = '<secreto de prueba>'
$env:CHAOS_TOKEN = '<mismo valor que en gateway>'
node infra/demo/sembrar.mjs
```

Para los `.mjs`, `DEMO_ADMIN_TOKEN` puede sustituir al login administrativo. Las cargas k6 siempre hacen login con usuario/contraseña; no usan ese token. Los logins esperan `{ access_token }` y envían `{ username, password }` a `/auth/login`.

La siembra busca usuarios por `usuario`/`username`, valida su rol, crea el tipo de comida `DEMO BANDEJA`, dos comidas, un estado, dos mesas y una tiquetera de 50 tickets. Usa claves de idempotencia estables y reutiliza lo existente; no cambia contraseñas, no borra datos ni recarga una tiquetera consumida. No ejecutar dos siembras simultáneamente. `resultados/semilla.json` conserva solamente IDs, alias y un cuerpo de orden; nunca JWT ni contraseñas.

El DTO de tiqueteras actual no tiene campo nombre. **DEMO-CONTENCION** es el alias del manifiesto y el nombre del cliente dueño; la tiquetera se identifica por cliente y saldo inicial 50. Ese cliente debe estar dedicado a la prueba. Para repetir contención, usar otro `K6_CLIENTE_USERNAME` y otra `DEMO_CLIENTE_CEDULA`, sembrar de nuevo y usar la nueva tiquetera; conservar los resultados anteriores. No recargarla: rompería la precondición y la igualdad de consumo puro.

## Carga de 1.000 usuarios

```powershell
$semilla = Get-Content infra/demo/resultados/semilla.json -Raw | ConvertFrom-Json
$env:K6_ORDEN_JSON = $semilla.orden | ConvertTo-Json -Depth 10 -Compress
$env:K6_TIQUETERA_ID = '<otra tiquetera de demo del mismo cliente, distinta de DEMO-CONTENCION>'
k6 run infra/demo/k6/carga-1000.js
```

La carga mixta no usa automáticamente la tiquetera de contención: reservar sus 50 tickets hasta ese experimento. Aprovisionar otra por API para la carga, con el mismo cliente de prueba; si se quiere verificar también esa wallet, añadirla a `DEMO_TIQUETERA_IDS`.

Escenario `ramping-vus`: rampa de 30 s hasta 1.000, meseta de 60 s y descenso de 15 s. Cada VU recorre un ciclo de diez operaciones: siete lecturas (`comidas`, `productos`, `mesas`, `tiqueteras/:id`), dos órdenes en efectivo y un consumo de un ticket. La mezcla agregada es aproximadamente 70/20/10 al cortar el escenario. Los JWT de cajero, mesero y cliente se obtienen en `setup`; no se hace login por petición. Pausa predeterminada de 1 s entre operaciones, configurable con `K6_SLEEP_SECONDS`.

Umbrales:

- `http_req_failed{tipo:lectura}` < 1 %.
- `http_req_duration{tipo:lectura}` p95 < 800 ms.
- `respuestas_5xx` exactamente 0, incluidas escrituras y preparación.
- 429 se contabiliza en `respuestas_429`, separado de los fallos HTTP esperados; 409/423 de escritura son conflictos esperados.

El rate limit por IP de arquitectura es 200 RPS: una carga local de 1.000 VUs puede producir muchos 429. El JSON permite mostrar la limitación; pasar estos umbrales por sí solo no prueba que se atendieron todas las operaciones, por eso hay que exponer también las cantidades de 2xx y 429. `K6_ORDEN_JSON` debe ser una orden válida para los datos sembrados. Las claves de idempotencia son distintas por operación, VU y ejecución.

## Contención: mil intentos sobre cincuenta tickets

```powershell
$semilla = Get-Content infra/demo/resultados/semilla.json -Raw | ConvertFrom-Json
$env:K6_CONTENCION_ID = $semilla.contencionId
k6 run infra/demo/k6/contencion-tiquetera.js
```

`per-vu-iterations`, 1.000 VUs y una iteración por VU: exactamente un intento de consumo por usuario. Cada petición consume un ticket y usa UUID de orden y clave de idempotencia únicos. `setup()` calcula un instante común 10 s después (`K6_BARRIER_MS`); cada VU espera hasta ese instante antes de enviar su petición. La simultaneidad es aproximada y depende del planificador y los recursos del equipo.

La precondición exige saldo inicial y actual de 50. Se exigen **50 respuestas 200, 950 respuestas 409, cero estados inesperados y 1.000 iteraciones**. Un 423 o un 429 hace fallar esta prueba estricta: no se reintenta una petición para esconder la contención o la limitación. Ajustar la capacidad/rate limit del entorno de demo antes de ejecutar si procede; el kit no cambia el servidor. Terminar con invariantes para confirmar saldo 0 y conservación.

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

Consulta `/ops/invariantes`: exige `ok=true` y los cuatro contadores en cero. Además, para cada tiquetera de prueba consulta su detalle y `/tiqueteras/:id/movimientos`, suma todos los consumos y exige `sum(consumos) == saldoInicial - saldoActual`, con saldo no negativo. Acepta `saldoDisponible` como nombre heredado y `monto` como cantidad heredada de tickets. Permite una sola carga de apertura que vaya de cero al saldo inicial, registrada por el monolito. Rechaza recargas adicionales, devoluciones o ajustes: esas wallets requieren otra ecuación y no pertenecen a esta prueba de consumo puro.

Sin historial completo, campos numéricos o tipos reconocidos, la comprobación falla. Las listas pueden ser arrays o `{items|data|results: [...]}`; si incluyen `total`, debe coincidir con su longitud, y no deben indicar página siguiente. Si los servicios implementan paginación diferente hay que adaptar la lectura completa antes de considerar válida la evidencia. Ejecutar sin tráfico; una segunda lectura detecta cambios de saldo/versión durante la comprobación. Cualquier fallo devuelve código 1 y un JSON con `ok=false`.

## Guion narrado

```powershell
node infra/demo/demo.mjs --pausa
# Alternativa para las acciones de caos:
node infra/demo/demo.mjs --pausa --docker
```

Encadena siembra → topología → contención → failover de caja → cocina y cola → invariantes. `--pausa` espera Enter antes de cada paso para explicar. Sin ese argumento corre seguido. Se detiene en la primera etapa fallida y guarda resumen; no declara aprobadas etapas pendientes. La carga mixta es una demostración adicional separada para no gastar los 50 tickets antes de contención. Antes del guion verificar el fixture de pago, la disponibilidad de `ordenes-cocina` y el saldo 50 de la wallet.

## Adaptadores de DTO y resultados

Las creaciones de menú/mesas/usuarios y el cuerpo público de órdenes no están detallados en arquitectura: se reutilizan los DTO actuales del monolito. Overrides: `DEMO_TIPOS_PATH`, `DEMO_TIPO_JSON`, `DEMO_ESTADO_JSON`, `DEMO_ORDEN_JSON`. Los dos últimos cuerpos se pasan completos, sin mezclar campos. `DEMO_ORDEN_JSON` afecta siembra y caos de cocina; `K6_ORDEN_JSON` es el cuerpo de la carga mixta. Si cambian los DTO, ajustar estos fixtures o los adaptadores del kit con los constructores dueños; ningún archivo de servicios se modifica aquí.

Todo JSON se guarda en `infra/demo/resultados/`, excluido de git mediante un `.gitignore` local. k6 genera su resumen con sufijo de ejecución (`DEMO_RUN_ID` opcional); Node guarda fecha, métricas y cumplimiento. Se debe ejecutar k6 desde backend para que su salida relativa quede allí. Mantener los archivos de una corrida para la sustentación; el kit no sube ni publica evidencia.

Scripts npm propuestos al dueño de `package.json` (no agregados por este constructor):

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

Uso futuro: `npm run demo:caos -- caja-lider`, `npm run demo -- --pausa`. Estado de entrega: **no verificado** con k6, Docker ni servicios; no se ejecutaron builds ni tests por instrucción de la tarea.
