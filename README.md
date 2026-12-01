# Tiquetera — Backend

API para gestionar usuarios, mesas, pedidos, pagos, tiqueteras y cierres de caja de un restaurante. Usa NestJS 10, TypeScript, TypeORM, PostgreSQL, Passport/JWT y Swagger. Este repositorio se publica por separado del frontend Ionic/Angular. Se conservan dos formas de ejecución: la API monolítica histórica y el despliegue de demostración de microservicios descrito abajo.

## Requisitos e instalación

Node.js 22 y npm; PostgreSQL disponible con una base de datos preparada para ejecutar la API monolítica. Docker Compose v2 y k6 son opcionales para monitoreo y carga. Los scripts `.sh` requieren Bash y las herramientas de servidor correspondientes (por ejemplo, `pg_dump`).

Desde la raíz de este repositorio:

```sh
npm ci
cp .env.example .env
```

En PowerShell, usa `Copy-Item .env.example .env`. Edita `.env` con tu conexión `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE`, un `JWT_SECRET` propio y `CORS_ORIGINS` para el frontend. Revisa también `PORT` y las opciones de caché en [.env.example](.env.example). Nunca publiques `.env` ni uses credenciales de ejemplo en producción.

## Desarrollo y scripts

```sh
npm run start:dev
```

Por defecto, la API escucha en `http://localhost:3000/api`. Configura PostgreSQL antes de iniciar. Los scripts de Nest permiten `start`, `start:debug`, `build` y `start:prod` (requiere `dist/`). `format` aplica formato; `lint` puede modificar archivos, por lo que para revisión sin cambios se usa `npx eslint "{src,test}/**/*.ts"`.

## Pruebas

| Comando | Uso |
| --- | --- |
| `npm test` | Pruebas unitarias Jest |
| `npm run test:watch` / `npm run test:cov` | Modo observación / cobertura |
| `npm run test:e2e` | E2E de la API con Jest |
| `npm run test:integration` | Integración; requiere la BD y configuración de prueba |
| `npm run test:load:pedidos` / `test:load:tiqueteras` / `test:load:cierre` / `test:load:rendimiento` | Escenarios k6 individuales (anteponer `npm run` a cada nombre) |
| `npm run test:load:completo` / `npm run test:load:all` | Ejecutor combinado k6 |
| `npm run test:load:report` / `npm run test:load:dashboard` | Resultados JSON / envío a InfluxDB local |
| `npm run test:load -- infra/k6/run-tests.js` | Ejecutar un archivo k6 explícito |

Usa una BD de pruebas y usuarios precargados: las pruebas de carga crean operaciones. Exporta `K6_BASE_URL` (por defecto `http://localhost:3000/api`), `K6_MESERO_PASSWORD`, `K6_CAJERO_PASSWORD` y `K6_CLIENTE_PASSWORD` en el entorno del proceso k6. Los usuarios se configuran con `K6_MESERO_USERNAME`, `K6_CAJERO_USERNAME` y `K6_CLIENTE_USERNAME` (por defecto `pepe`, `yenser` y `kaiser`). k6 local no carga `.env` automáticamente. Las pruebas Cypress viven en el repositorio frontend.

## Infraestructura y documentación

`npm run monitoring:up` inicia API, InfluxDB y Grafana; `npm run monitoring:down` los detiene. Agrega a `.env` `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` y las variables k6 anteriores. `MONITORING_DB_HOST` puede cambiar el host de PostgreSQL visto desde Docker (por defecto `host.docker.internal`); la BD debe aceptar conexiones del contenedor. Grafana está en `http://localhost:3001`, InfluxDB en `http://localhost:8086` y la API en el puerto 3000. Detén la API local antes de iniciar la API del compose.

Para lanzar carga dentro del contenedor, desde este repositorio:

```sh
docker compose --env-file .env -f infra/docker-compose.monitoring.yml run --rm k6
```

Estructura: `src/` contiene la API; `test/`, las pruebas; `database/`, recursos SQL; `infra/`, k6, Nginx, Grafana, compose y scripts de servidor; `docs/`, documentación técnica y planes. `infra/scripts/deploy.ps1` empaqueta builds existentes y acepta `-FrontendPath`; `backup.sh` y `security-check.sh` aceptan `FRONTEND_ROOT` cuando el frontend no está en la carpeta hermana `tiquetera-app`.

- [Guía de despliegue](docs/deployment.md)
- [Documentación técnica](docs/DOCUMENTACION_TECNICA.md)
- [API](docs/api-documentation.md)
- [Backups, logs y monitoreo](docs/BACKUPS_LOGS_MONITOREO.md)
- [Versiones y alternativas de despliegue](docs/DESPLIEGUE_VERSIONES.md)

Las guías extensas conservan propuestas históricas; los comandos operativos actuales están en este README y `package.json`. CI verifica este repo y genera `dist/`; el despliegue a producción se prepara manualmente. Ejecución de builds, pruebas, contenedores y despliegue durante esta reubicación: **no verificado**.

## Demostración de microservicios

Modelo para la sustentación: [C4 — contexto, contenedores y componentes](docs/microservicios/C4.md).

Este Compose levanta gateway, menú (2 réplicas), órdenes y worker de cocina, tiqueteras (3 réplicas), caja (2 nodos), PostgreSQL, Redis, RabbitMQ, Prometheus y Grafana. Es un entorno local de demostración, no un despliegue de producción ni una configuración de alta disponibilidad: todo corre en una máquina y PostgreSQL es una instancia única. Requisitos: Docker Engine con Compose v2 reciente (`up --wait`), espacio para las imágenes y volúmenes, y Node.js 22 para los scripts de la demo. Instala k6 aparte para las pruebas de carga. El control de caos desde el gateway necesita acceso al socket Docker que monta el Compose.

Desde esta carpeta, prepara configuración local:

```powershell
Copy-Item .env.example .env
```

Edita `.env`; no publiques el archivo ni uses los valores `replace-with-*`. Para el Compose micro son obligatorios `DB_USER`, `DB_PASSWORD`, `JWT_SECRET`, `INTERNAL_TOKEN`, `REDIS_PASSWORD`, `REDIS_URL`, `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, `RABBITMQ_URL`, `CHAOS_TOKEN`, `DOCKER_GID`, `GRAFANA_ADMIN_USER` y `GRAFANA_ADMIN_PASSWORD`. Las credenciales incluidas en las URL deben corresponder a sus respectivos passwords y codificarse como URL cuando contengan caracteres especiales. Para una base de demo desechable, deja `DB_SYNC=true` como en el ejemplo; no uses sincronización automática como estrategia de migraciones de producción. Define también `ADMIN_BOOTSTRAP_USERNAME` y `ADMIN_BOOTSTRAP_PASSWORD` si necesitas que el gateway cree el primer administrador. `DOCKER_GID` debe corresponder al grupo con acceso al socket Docker en el host; la ruta montada presupone un host compatible con `/var/run/docker.sock`.

Inicia y espera a que los servicios estén sanos:

```powershell
docker compose -f docker-compose.micro.yml up -d --wait
```

URLs desde el host:

| Componente | Dirección | Acceso |
| --- | --- | --- |
| Gateway/API | `http://localhost:3000/api` | Entrada de la app y de los scripts de demo |
| Grafana | `http://localhost:3001` | Usuario y contraseña definidos en `.env` |
| Prometheus | `http://localhost:9090` | Solo loopback |
| Panel de operaciones | `http://localhost:4200/admin/operaciones` | Inicia el frontend con `npm start` desde `tiquetera-app`; entra como admin |
| RabbitMQ Management | No tiene URL publicada en este Compose | `rabbitmq:15672` solo está en la red Docker; no hay mapeo de puerto al host. Para inspección desde el host usa `docker compose -f docker-compose.micro.yml exec rabbitmq rabbitmqctl list_queues name messages_ready messages_unacknowledged`. |

Las cuentas públicas de demo son `isa` (Isa, admin), `yenser` (Yenser, cajero), `pepe` (Pepe, mesero), `kaiser` (Kaiser, cliente) y `luis` (Luis, segundo mesero porque no existe rol cocina), todas con clave `12345678`. Estos valores de `.env.example` son exclusivamente para una demo desechable; sustituirlos fuera de ella. La siembra actualiza los usuarios demo anteriores conservando sus IDs; si la BD ya tiene un admin, seguir el procedimiento de autenticación inicial en la guía del kit. No se cambió la política de contraseñas del servidor.

Con el stack levantado, prepara las credenciales de prueba y fixtures indicados en [la guía del kit de demo](infra/demo/README.md). Desde esta carpeta, los comandos principales son:

```powershell
node infra/demo/sembrar.mjs
# Preparar las dos wallets y K6_ORDEN_JSON según infra/demo/README.md.
$env:MSYS_NO_PATHCONV = '1'
docker run --rm --network tiquetera-micro_default --mount "type=bind,source=$($PWD.Path),target=/work" -w /work -e K6_BASE_URL=http://gateway:3000/api -e K6_TIQUETERA_ID -e K6_ORDEN_JSON -e K6_CAJERO_USERNAME -e K6_CAJERO_PASSWORD -e K6_MESERO_USERNAME -e K6_MESERO_PASSWORD -e K6_CLIENTE_USERNAME -e K6_CLIENTE_PASSWORD -e DEMO_RUN_ID grafana/k6:0.57.0 run infra/demo/k6/carga-1000.js
docker run --rm --network tiquetera-micro_default --mount "type=bind,source=$($PWD.Path),target=/work" -w /work -e K6_BASE_URL=http://gateway:3000/api -e K6_CONTENCION_ID -e K6_CAJERO_USERNAME -e K6_CAJERO_PASSWORD -e DEMO_RUN_ID grafana/k6:0.57.0 run infra/demo/k6/contencion-tiquetera.js
node infra/demo/caos.mjs caja-lider
node infra/demo/caos.mjs tiquetera-replica
node infra/demo/caos.mjs menu-replica
node infra/demo/caos.mjs cocina-cola
node infra/demo/invariantes.mjs
```

La siembra y los experimentos requieren credenciales de admin y, según el flujo, cajero/mesero/cliente; los de caos requieren además el mismo `CHAOS_TOKEN` de `.env`. Consulta la guía enlazada para configurar variables, saldo de prueba y comandos de restauración. La aceptación k6 usa la red interna de Compose y atraviesa el gateway; los fallos del relay por `host.docker.internal` con poca RAM en Windows están documentados separadamente en [G5-bis](infra/demo/G5-BIS-DIAGNOSTICO.md). **Sincroniza el reloj del host (NTP): los leases dependen del tiempo.** Los resultados de la carga y el caos dependen del hardware, la red y la configuración local; el kit documenta criterios, pero no se deben presentar ejecuciones aún no realizadas como evidencia.

Documentación nueva: [decisiones técnicas](docs/microservicios/DECISIONES.md), [diagramas](docs/microservicios/DIAGRAMAS.md) y [guion de sustentación y preguntas](docs/microservicios/GUION-SUSTENTACION.md). La arquitectura y los contratos están en [ARQUITECTURA.md](docs/microservicios/ARQUITECTURA.md).
