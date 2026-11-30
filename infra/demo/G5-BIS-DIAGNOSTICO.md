# G5-bis: transporte, capacidad y comparación de redes

Fecha: 2026-11-30. Constructor trabajando solo, sin subagentes y sin commits. Solo backend; no se tocó `tiquetera-app/` ni los contenedores ajenos Atlas. Stack micro levantado y reconstruido con el archivo de entorno externo indicado por el coordinador; no se copiaron secretos al repositorio. La siembra migró las cuentas anteriores a isa/yenser/pepe/kaiser/luis conservando sus IDs y las modificaciones del otro constructor.

## Estado de aceptación

**Decisión del orquestador, 2026-11-30:** la aceptación usa `--network tiquetera-micro_default` y `http://gateway:3000/api`, con el generador dentro de la red y atravesando el gateway. Las corridas de carga y contención cumplen los criterios en este trayecto; la revisión y repetición del orquestador quedan pendientes. El orquestador clasifica el trayecto por `host.docker.internal` como limitación del port-forward de Docker Desktop en Windows con poca RAM. Status 0 corresponde al cliente/relay sin respuesta HTTP, no a un código HTTP emitido por el sistema. **No declarar aprobada la trayectoria por el puerto publicado de Windows:** sus resultados fallidos se conservan y no se intercambian con los de la red interna.

Todas las corridas usan `grafana/k6:0.57.0`, 1000 VUs, los scripts del kit, sus mismos thresholds y pausas. Carga mixta conserva rampa 30 s / meseta 60 s / descenso 15 s, `semilla.json.orden`, los tres roles y RATE_LIMIT_RPS=5000. No se redujo la carga ofrecida ni se relajaron los criterios originales. Los nuevos thresholds `count>=0` únicamente materializan conteos por status en el JSON; los criterios originales siguen intactos.

## Diagnóstico y cambios

- Las inesperadas de contención se reproducen como **status 0, `request timeout`**: no son códigos HTTP y por eso no incrementaban el contador 5xx. En `g5bis-baseline-cont` hubo 50 HTTP 200, 949 HTTP 409 y un status 0. No hay telemetría por respuesta de las 35 originales: su identificación individual retrospectiva queda **no verificado**. Los scripts ahora registran cada inesperada y los conteos por status.
- Los logs muestran intentos agotados a los 2 s, algunos tras gastar 1,6–1,9 s en la cola de sockets. Esos intentos contaban como fallos del circuito y su apertura multiplicaba los 503 «No hay instancias disponibles». El proxy ahora tiene 32 sockets por origen, 256 totales para los ocho orígenes configurados y 8 libres por origen. La cola de órdenes conserva el límite 16; las lecturas admiten hasta 8 en cola y luego reciben 429 antes de enviarse. Los consumos de contención no reciben esta nueva admisión de lecturas.
- Se observó también un reset inmediato de una conexión reutilizada a menú. Solo un GET sin cuerpo puede repetirse una vez en conexión nueva ante `ECONNRESET` de un socket reutilizado, sin headers recibidos y dentro del plazo original. POST nunca se reintenta. Una nueva conexión que falla sigue marcando caída; no se suprimen los 5xx del servidor.
- Órdenes admite cuatro sagas simultáneas por defecto. Después de persistir orden + clave idempotente, espera hasta 900 ms por la ejecución; si esta sigue activa, devuelve el estado durable actual, posiblemente PENDIENTE. Mantiene ocupado el cupo hasta que termine el trabajo real. La recuperación conserva el advisory lock existente. PENDIENTE no cuenta como CONFIRMADA en k6: siguen exigiéndose al menos 1000 confirmaciones reales.
- Caja descargaba y canonizaba su historial completo cada segundo: una muestra en reposo mostró alrededor de 66 % de un núcleo en el líder. Ahora compara el ancla del prefijo ya verificado y las entradas nuevas del log inmutable. En promoción vuelve a la comprobación completa; si falta el ancla del peer/local, vuelve a sincronizar desde cero. Divergencia del ancla o peer adelantado sigue causando step-down. Tras el cambio se observaron aproximadamente 1,6 % por nodo en reposo. El endpoint de invariantes conserva la comprobación completa.
- JwtService y Passport reutilizan un KeyObject HMAC, evitando intentar interpretar el secreto como una clave pública PEM en cada petición. Se verifica cada firma y cada expiración; no se cachean resultados de autorización. El adaptador de tipos de Passport está explicado en código; no hay `ts-ignore` nuevo.

## Resultados conservados

Los archivos citados están en `infra/demo/resultados/`, ignorados por git.

| Corrida | Trayecto | Resultado |
| --- | --- | --- |
| `g5bis-baseline-cont` | puerto Windows | 50 OK, 949 conflictos, 1 status 0; p95 1945,110 ms; salida 99 |
| `g5bis-baseline-mixed` | puerto Windows | 71191 peticiones, 1770 CONFIRMADAS, 24 5xx / inesperadas; lectura p95 690,203 ms; salida 99 |
| `g5bis-final32-cont` | puerto Windows | 50 OK, 950 conflictos, 0 inesperadas; p95 1569,098 ms; salida 99 por latencia |
| `g5bis-direct-cont` | red Compose | 50 OK, 950 conflictos, 0 inesperadas/5xx/429, saldo 0; p95 1191,072 ms; salida 0 |
| `g5bis-bounded-direct-mixed` | red Compose | 75678 peticiones, 3046 CONFIRMADAS, 0 PENDIENTES, 12093 órdenes 429, 14439 respuestas 429 totales, 0 5xx / inesperadas / status 0 en órdenes; lectura p95 339,237 ms; salida 0 |
| `g5bis-bounded-host-mixed` | puerto Windows | 58006 peticiones, 1639 CONFIRMADAS, 0 PENDIENTES, 8891 órdenes 429; 2617 respuestas 5xx y 1073 órdenes inesperadas (803 status 0); 32610 lecturas 200, 2911 lecturas 429 y 5073 lecturas inesperadas; lectura p95 2996,076 ms; salida 99 |
| `g5bis-final-direct-mixed` | red Compose, repetición final | 77449 peticiones, 3418 CONFIRMADAS, 0 PENDIENTES, 12075 órdenes 429; 52534 lecturas 200 y 1687 lecturas 429, 0 lecturas inesperadas; 0 5xx y 0 órdenes inesperadas; lectura p95 253,630 ms; salida 0 |
| `g5bis-final-direct-cont` | red Compose, repetición final | 1000 iteraciones, 50 HTTP 200, 950 HTTP 409, 0 inesperadas/5xx/429, saldo 0; p95 1238,255 ms; salida 0 |

El log `g5bis-bounded-direct-gateway.log` tiene cero errores de proxy y cero «No hay instancias disponibles» durante la primera carga interna verde. La wallet mixta `d84d37f6-650b-4245-99f4-fd456b3e2765` pasó de 100000 a 92448 en esa corrida: 7552 consumos aplicados, sin recargas. `invariantes.mjs` pasó por API tras esa carga; el primer intento inmediato agotó su timeout y el segundo terminó con `ok=true`. Se conservan ambos resultados, sin limpiar datos.

Tras las repeticiones finales, `invariantes.mjs` terminó de nuevo con salida 0: wallet mixta saldo 79218 y 20782 consumos acumulados; wallet de contención `4c2094fc-53be-4c40-b8ac-b7653bfd0205` saldo 0 y 50 consumos. Los cuatro contadores del servidor están en cero y `ok=true`. Las 15 unidades del stack micro quedaron running/healthy; Atlas no se modificó. El archivo `g5bis-final-direct-gateway.log` conserva los logs desde las 21:47 UTC, después de terminar la prueba por Windows y durante las dos repeticiones internas finales.

En el diagnóstico del equipo, Windows informó **475952 KiB de RAM física libre** (aproximadamente 465 MiB), de 15927668 KiB totales; Docker informó 16 CPUs y 7895859200 bytes de memoria asignada. Esto es evidencia de presión de memoria, no demostración por sí sola de que explique todas las diferencias de red. No se cerraron aplicaciones del usuario, se cambiaron límites globales de WSL ni se tocaron Atlas para forzar un verde. Un experimento ampliando el backlog del gateway tampoco resolvió el caso y se retiró del código final.

## Reproducción

Desde backend, después de cargar el entorno externo y preparar `K6_TIQUETERA_ID`, `K6_ORDEN_JSON` o `K6_CONTENCION_ID` como explica README:

```powershell
$env:MSYS_NO_PATHCONV = '1'
docker run --rm --network tiquetera-micro_default --mount "type=bind,source=$($PWD.Path),target=/work" -w /work -e K6_BASE_URL=http://gateway:3000/api -e K6_TIQUETERA_ID -e K6_ORDEN_JSON -e DEMO_RUN_ID grafana/k6:0.57.0 run --quiet infra/demo/k6/carga-1000.js
docker run --rm --network tiquetera-micro_default --mount "type=bind,source=$($PWD.Path),target=/work" -w /work -e K6_BASE_URL=http://gateway:3000/api -e K6_CONTENCION_ID -e DEMO_RUN_ID grafana/k6:0.57.0 run --quiet infra/demo/k6/contencion-tiquetera.js
```

Para comparar el puerto Windows: retirar `--network tiquetera-micro_default` y usar `K6_BASE_URL=http://host.docker.internal:3000/api`. Ejecutar un comando pesado a la vez y usar una wallet nueva de 50 para cada contención.

## Archivos editados en esta continuación

- `.env.example`, `docker-compose.micro.yml`.
- `apps/gateway/src/proxy/proxy.service.ts` y su `.spec.ts`.
- `apps/ordenes/src/ordenes.service.ts` y su `.spec.ts`.
- `apps/caja/src/caja.service.ts` y su `.spec.ts`.
- `libs/common/src/auth.ts`, `auth.spec.ts`, `common.module.ts`, `common.module.spec.ts` (nuevo) y `config.ts`.
- `infra/demo/k6/carga-1000.js`, `contencion-tiquetera.js`, `infra/demo/README.md` y este informe.
- `README.md` y `docs/microservicios/GUION-SUSTENTACION.md`: comandos Docker de aceptación en red interna, según la decisión del orquestador.

El árbol ya contenía cambios de G4/G5 y de otros constructores; `git status` completo no equivale a esta lista. No se revirtieron esos cambios. `sembrar.mjs` escribió el manifiesto ignorado, y las cargas escribieron evidencia ignorada.

## Verificación pendiente del orquestador

Se reconstruyeron las cinco aplicaciones en Docker y quedaron healthy. Se añadieron pruebas de reset GET frente a POST, admisión de lecturas, retención de capacidad de sagas PENDIENTES, comparación incremental y divergencia/reset de caja, y compatibilidad/firma/expiración JWT. **Jest, lint y tsc del árbol final: no verificado**; no se ejecutaron por la regla del constructor. `git diff --check` terminó sin errores de espacios. El orquestador confirmó que ejecutará tsc/lint/Jest y repetirá las corridas de aceptación por la red interna. El trayecto Windows queda documentado como limitación fuera de ese criterio, sin esconder sus fallos.
