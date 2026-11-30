# Integración del stack de microservicios

Estado de ejecución de esta entrega: **no verificado**. El constructor no ejecutó pruebas, builds, lint ni comandos Docker. Estas pruebas usan Jest y `fetch` nativo de Node; no usan mocks ni acceden directamente a servicios, bases de datos o Redis.

## Preparación y ejecución

Desde `backend/`, con dependencias instaladas (`npm ci`), Node **20 o superior**, Docker y un entorno de demo dedicado:

1. Configurar `.env` con las variables requeridas por `docker-compose.micro.yml`, incluyendo `ADMIN_BOOTSTRAP_USERNAME` y `ADMIN_BOOTSTRAP_PASSWORD`. Nunca versionar `.env`.
2. Levantar el stack: `docker compose --env-file .env -f docker-compose.micro.yml up -d --build --wait`.
3. La suite consulta `/api/config-precios-comidas` antes de crear la orden. Si recibe 404, crea la configuración inicial mediante el **PUT** que expone el controlador de menú, con precio completo 10000 y porcentajes 60/40, y comprueba una nueva lectura. Una configuración existente se conserva; un 500 u otro error hace fallar el caso.
4. Exportar en la terminal las mismas credenciales del administrador. Jest no carga `.env` automáticamente. Si ya había un administrador, el bootstrap no cambia sus credenciales: usar las de ese administrador existente.
5. Ejecutar `npm run test:micro`.

Ejemplo PowerShell (sustituir los valores):

```powershell
$env:GATEWAY_URL = 'http://localhost:3000'
$env:ADMIN_BOOTSTRAP_USERNAME = '<administrador>'
$env:ADMIN_BOOTSTRAP_PASSWORD = '<contrasena>'
npm run test:micro
```

`GATEWAY_URL` es el origen del gateway, sin `/api`; por defecto `http://localhost:3000`. La configuración propia `test/micro/jest-micro.json` usa timeout de 120 s y ejecución serial para reducir consumo de memoria. Cada petición tiene timeout y los 50 consumos del caso de contención se envían concurrentemente con `Promise.allSettled`.

## Cobertura y resultados esperados

- Health live/ready: 200; rutas `/api/internal/*`: 404 con y sin JWT; `/api/ops/topology` y `/api/ops/invariantes`: 401 sin JWT. La raíz `/api/ops` no tiene endpoint y no se incluye en esta comprobación.
- Dos lecturas consecutivas de `/api/comidas`: segunda con `x-cache: HIT` y mismo contenido (caché compartida entre réplicas).
- Tiquetera nueva de 5 tickets: 50 intentos con UUID de orden y clave de idempotencia distintos; exactamente 5 respuestas 200 y 45 respuestas 409 `SALDO_INSUFICIENTE`; saldo final 0. No hay reintentos ni tolerancia a 423, 429, 5xx o errores de transporte.
- Orden nueva con tiquetera: `CONFIRMADA`, pago registrado y exactamente un ticket consumido. Crea cliente, mesero, tiquetera, estado, mesa y comida por las API públicas; si falta configuración de precios (404), la siembra por PUT antes de crear la orden.
- Compensación por fallo de pago: **no verificado**, caso `test.skip` con motivo explícito. El contrato describe la compensación pero no define un mecanismo determinista de inyección de fallo en el paso de pago. Un monto insuficiente se rechaza antes del consumo y no prueba esta saga. No se simula un resultado exitoso.
- `/api/ops/invariantes`: `ok: true` al final, incluso si falló un caso previo. Los datos previos del stack también participan en las invariantes.

Cada ejecución crea datos nuevos con nombres `micro-*`; los conserva para inspección y no elimina ni recarga fixtures consumidos. Los estados de mesa se reutilizan por nombre canónico `disponible` (se crea si falta); no se crean estados `micro-*`. No ejecutar simultáneamente con carga, cambios de menú u otras pruebas sobre el mismo stack. El límite de peticiones del gateway debe permitir la ráfaga de 50 consumos (valor por defecto del contrato: 200 RPS).

## Failover optativo

```powershell
$env:CHAOS = '1'
$env:CHAOS_TOKEN = '<mismo-token-del-gateway>'
npm run test:micro
```

Sin `CHAOS=1` el caso aparece omitido. Con esa variable necesita ambos nodos de caja sanos, exactamente un líder, `CHAOS_TOKEN` y acceso Docker habilitado en el gateway. Detiene el líder mediante `/api/ops/chaos`, consulta `/api/ops/topology` y exige otro líder sano con mayor epoch en **menos de 5 s**, contando desde antes de enviar la solicitud de parada. Reinicia el nodo original en `finally` y espera que ambos vuelvan a estar sanos antes de consultar las invariantes finales; un error de restauración hace fallar el caso. Si el proceso se interrumpe externamente, restaurar el nodo detenido manualmente con Docker.

La suite informa fallos reales y omisiones; un `PASS` con la compensación omitida no demuestra ese escenario. Ejecución real y failover: **no verificado** hasta que el orquestador corra la suite contra el stack.
