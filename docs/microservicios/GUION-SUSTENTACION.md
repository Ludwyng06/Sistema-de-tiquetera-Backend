# Guion de sustentación — 15 minutos

## Antes de exponer

- Usa un entorno local desechable y credenciales de prueba. Prepara `.env`, usuarios de cada rol y fixtures según [el README del kit](../../infra/demo/README.md).
- Sincroniza el reloj del host (NTP): los leases dependen del tiempo.
- Arranca `docker compose -f docker-compose.micro.yml up -d --wait` y comprueba `docker compose -f docker-compose.micro.yml ps`. Verifica gateway, worker de cocina, dos nodos de caja, saldo 50 dedicado a contención, credenciales y acceso al socket Docker.
- En otra terminal, inicia el frontend desde `tiquetera-app` con `npm start`; inicia sesión como admin y deja abierto `http://localhost:4200/admin/operaciones`. Comprueba Grafana en `http://localhost:3001`.
- Ejecuta la siembra antes de la sesión, confirma que funciona la autenticación y guarda solo resultados reales. La interfaz de RabbitMQ no está publicada al host: observa cola en el panel o usa `docker compose -f docker-compose.micro.yml exec rabbitmq rabbitmqctl list_queues name messages_ready messages_unacknowledged`.
- La carga completa dura al menos 105 segundos, además del setup. k6 requiere usuarios existentes y una tiquetera distinta de la reservada para la prueba de contención.
- La aceptación usa `grafana/k6:0.57.0` dentro de `tiquetera-micro_default`, contra `http://gateway:3000/api`, conservando 1000 VUs y los thresholds. El gateway debe arrancar con RATE_LIMIT_RPS=5000 para este ensayo. El puerto publicado de Docker Desktop en Windows con poca RAM tiene una limitación de relay documentada en [G5-bis](../../infra/demo/G5-BIS-DIAGNOSTICO.md): status 0 significa timeout del cliente/relay sin respuesta HTTP. No confundirlo con un código 5xx del sistema ni mezclar ambos trayectos como una sola medición.

## Presentación cronometrada

| Minutos | Guion |
| --- | --- |
| 0:00–1:30 | **Problema.** Un sistema de restaurante coordina catálogo, pedido, saldo, pago y cocina. Las escrituras concurrentes y fallas entre pasos pueden dejar saldo negativo, cobro duplicado o una orden sin atender. |
| 1:30–3:00 | **Propuesta.** Se separan responsabilidades para mostrar consistencia, resiliencia y escalado. Aclara desde el inicio: esto es una demo local; no es una plataforma productiva multi-región. |
| 3:00–5:00 | **Arquitectura y stack.** Explica gateway y cinco servicios NestJS, bases lógicas por dominio, Redis para coordinación/caché, RabbitMQ para trabajo asíncrono, PostgreSQL para persistencia, Prometheus/Grafana para observabilidad e Ionic/Angular para el panel. Expón los trade-offs con [las ADR](DECISIONES.md). |
| 5:00–6:00 | **Panel.** Muestra topología y salud, roles/epochs de caja, estado de circuitos, cola e invariantes. No confundas métricas locales o un estado healthy con una garantía de alta disponibilidad. |
| 6:00–8:00 | **Carga.** Lanza k6 si el tiempo y el entorno lo permiten. Indica el número de VUs, duración, 2xx/409/429/5xx y p95 que realmente reporta el resumen; distingue escrituras rechazadas y errores. |
| 8:00–10:00 | **Concurrencia.** Ejecuta la contención sobre una tiquetera dedicada; explica el lock Redis y por qué PostgreSQL valida el fencing token y el saldo. Enseña invariantes solo si el script termina con `ok=true`. |
| 10:00–12:30 | **Falla y mensajería.** Demuestra failover de caja o pausa del worker y backlog de cocina. Enseña el epoch nuevo o el drenaje de la cola y la compensación/outbox. Si falla el experimento, activa el plan B y no declares éxito. |
| 12:30–14:00 | **Conclusiones y límites.** Resume qué se protege, qué evidencia se obtuvo y qué no se puede afirmar: Redis y PostgreSQL son instancias únicas, el despliegue corre en una máquina y RPO 0 depende del seguidor vivo. |
| 14:00–15:00 | **Preguntas.** Responde con las limitaciones y decisiones de las siguientes preguntas frecuentes; no inventes resultados ausentes. |

## Comandos para la demo en vivo

En PowerShell, desde la carpeta `backend` (las variables secretas son placeholders; usa credenciales de demo existentes):

```powershell
docker compose -f docker-compose.micro.yml ps
node infra/demo/sembrar.mjs

# Contención estricta: la semilla debe tener una tiquetera dedicada con saldo 50.
$semilla = Get-Content infra/demo/resultados/semilla.json -Raw | ConvertFrom-Json
$env:K6_CONTENCION_ID = $semilla.contencionId
$env:MSYS_NO_PATHCONV = '1'
$env:DEMO_RUN_ID = 'contencion-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
docker run --rm --network tiquetera-micro_default --mount "type=bind,source=$($PWD.Path),target=/work" -w /work -e K6_BASE_URL=http://gateway:3000/api -e K6_CONTENCION_ID -e K6_CAJERO_USERNAME -e K6_CAJERO_PASSWORD -e DEMO_RUN_ID grafana/k6:0.57.0 run infra/demo/k6/contencion-tiquetera.js
node infra/demo/invariantes.mjs

# Demostraciones opcionales, sujetas al estado de los servicios y fixtures:
$env:K6_ORDEN_JSON = $semilla.orden | ConvertTo-Json -Depth 10 -Compress
$env:K6_TIQUETERA_ID = '<uuid de la segunda tiquetera con saldo suficiente>'
$env:DEMO_RUN_ID = 'carga-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
docker run --rm --network tiquetera-micro_default --mount "type=bind,source=$($PWD.Path),target=/work" -w /work -e K6_BASE_URL=http://gateway:3000/api -e K6_TIQUETERA_ID -e K6_ORDEN_JSON -e K6_CAJERO_USERNAME -e K6_CAJERO_PASSWORD -e K6_MESERO_USERNAME -e K6_MESERO_PASSWORD -e K6_CLIENTE_USERNAME -e K6_CLIENTE_PASSWORD -e DEMO_RUN_ID grafana/k6:0.57.0 run infra/demo/k6/carga-1000.js
node infra/demo/caos.mjs caja-lider
node infra/demo/caos.mjs cocina-cola
node infra/demo/invariantes.mjs

# Restaurar servicios tras una interrupción de la demo:
node infra/demo/caos.mjs restaurar
docker compose -f docker-compose.micro.yml ps
```

Para k6 de carga mixta también configura `K6_ORDEN_JSON` con una orden válida y `K6_TIQUETERA_ID` con una segunda tiquetera; no gastes antes la wallet de contención. El script de contención requiere 1.000 VUs y exactamente 50 respuestas 200 y 950 respuestas 409; no reduce automáticamente la escala. Los pasos de configuración de roles, claves y datos están en la guía del kit.

## Plan B ante imprevistos

| Imprevisto | Respuesta durante la exposición |
| --- | --- |
| **Red externa/inter-servicios** | La demo ya iniciada solo debería necesitar la red local de Docker; no dependas de descargas durante la exposición. Si falla la comunicación interna, comprueba el panel y `docker compose ... ps`/logs. Si no se recupera, detén los experimentos y explica el flujo con [los diagramas](DIAGRAMAS.md). Usa capturas/resúmenes guardados solo si proceden de una ejecución real identificable; si no hay evidencia, presenta únicamente el diseño. |
| **Docker caído** | No intentes reparar o reiniciar Docker frente al jurado. Informa que no hay entorno ejecutable, presenta la arquitectura y el plan de pruebas, y aclara que no es una demostración en vivo. Enseña resultados previos únicamente si son originales, conservan el resumen y no se presentan como una corrida actual. |
| **Reloj desfasado** | No pruebes liderazgo/leases mientras el reloj esté desincronizado ni cambies la hora a mitad de una corrida. Avisa que los vencimientos pueden dejar inválidos los tiempos del experimento, pospón el failover y explica el fencing con el diagrama. Corrige NTP y repite en otra corrida controlada. |
| **k6 lento o con 429** | El escenario de 1.000 VUs está configurado para 30 s de rampa, 60 s de meseta y 15 s de descenso; no tiene un modo corto documentado. Inícialo temprano y deja correr mientras explicas. Si no termina, cancélalo o deja que finalice según el tiempo disponible; reporta el resultado parcial como parcial. No llames a una ejecución menor equivalente a la prueba de 1.000 VUs ni ocultes 429/5xx. Continúa con contención o panel, o salta carga. |

## 12 preguntas probables y respuestas honestas

1. **¿Por qué microservicios y no un monolito?** La demo hace visibles límites de dominio, fallos parciales y escalado independiente. El monolito es más sencillo de operar; sin necesidad de equipos/despliegues independientes, esta separación añade complejidad que no siempre compensa.
2. **¿Por qué cinco servicios y esas fronteras?** Cada servicio posee un dominio cohesivo; el gateway es entrada y operaciones, y cocina es un worker de órdenes, no un sexto dominio. Las decisiones están resumidas en ADR 2.
3. **¿Cada servicio tiene su propio PostgreSQL?** Tiene base lógica propia, pero todas viven en un único servidor PostgreSQL en el Compose. No hay réplica de Postgres ni aislamiento ante la caída o saturación de ese servidor.
4. **¿Cómo se evita cobrar o consumir dos veces?** Se usan claves idempotentes, restricciones/actualizaciones condicionales y fencing para operaciones concurrentes. Esto reduce duplicados dentro de esos flujos; no equivale a una garantía universal de “exactamente una vez” en toda la red.
5. **¿Qué pasa si falla un paso de la orden?** La saga registra pasos y compensa operaciones completadas si el rechazo es definitivo. Ante un timeout ambiguo conserva/reintenta la operación con la misma clave para no revertir algo que quizá sí ocurrió.
6. **¿Se pierden mensajes si cocina está apagada?** La outbox se guarda junto al estado de la orden y publica a una cola durable; el worker confirma al persistir. La entrega puede repetirse, así que el consumidor deduplica. Redis y RabbitMQ son instancias únicas en esta demo.
7. **¿La cola garantiza procesamiento exactamente una vez?** No. La publicación y entrega son al menos una vez; un crash puede producir redelivery. La deduplicación evita repetir el efecto persistido en cocina.
8. **¿Qué significa RPO 0 en caja?** Solo puede sostenerse para escrituras replicadas/confirmadas mientras el seguidor está vivo y el flujo de replicación funciona. Si el peer no responde, caja puede operar degradada; el cambio de líder puede perder las escrituras no replicadas.
9. **¿Qué pasa si cae Redis?** Redis coordina lease/epoch de caja, lock/fencing y caché. Sin él no se puede afirmar coordinación correcta ni continuidad de esas funciones; además, es un punto único, no un clúster tolerante a fallas.
10. **¿Es alta disponibilidad si hay réplicas?** No en términos de infraestructura: todos los contenedores están en una sola máquina. Se demuestra recuperación de algunos procesos mientras Docker, host y dependencias únicas siguen disponibles, no tolerancia a la pérdida de host.
11. **¿Qué prueba que soporta 1.000 usuarios?** Solo un resultado real de k6 con su resumen, criterios, hardware y configuración. El script define 1.000 VUs; su presencia o un panel saludable no demuestra que ya se ejecutó ni que cumpla umbrales.
12. **¿Qué falta para producción?** Como mínimo, PostgreSQL/Redis/RabbitMQ con redundancia y recuperación probada, despliegue en más de un host, secretos y permisos endurecidos, migraciones, backups/restore probados, alertas, pruebas de carga repetibles y validación de seguridad. No se debe exponer el socket Docker ni usar `DB_SYNC=true` como sustituto de migraciones.

## Cuentas para el ensayo

Solo demo: `isa` / Isa / admin, `yenser` / Yenser / cajero, `pepe` / Pepe / mesero, `kaiser` / Kaiser / cliente y `luis` / Luis / segundo mesero. Clave de todos: `12345678`. No existe rol cocina. Ejecutar la [siembra del kit](../../infra/demo/README.md) antes del ensayo; la guía explica cómo renombrar las cuentas anteriores conservando sus IDs y autenticar la primera migración con el administrador existente. No usar estas claves en producción.
