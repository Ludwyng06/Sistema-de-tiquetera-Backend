# Tiquetera — Backend

API para gestionar usuarios, mesas, pedidos, pagos, tiqueteras y cierres de caja de un restaurante. Usa NestJS 10, TypeScript, TypeORM, PostgreSQL, Passport/JWT y Swagger. Este repositorio se publica por separado del frontend Ionic/Angular.

## Requisitos e instalación

Node.js 22 y npm; PostgreSQL disponible con una base de datos preparada. Docker Compose v2 y k6 son opcionales para monitoreo y carga. Los scripts `.sh` requieren Bash y las herramientas de servidor correspondientes (por ejemplo, `pg_dump`).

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

Usa una BD de pruebas y usuarios precargados: las pruebas de carga crean operaciones. Exporta `K6_BASE_URL` (por defecto `http://localhost:3000/api`), `K6_MESERO_PASSWORD`, `K6_CAJERO_PASSWORD` y `K6_CLIENTE_PASSWORD` en el entorno del proceso k6. Los usuarios se configuran con `K6_MESERO_USERNAME`, `K6_CAJERO_USERNAME` y `K6_CLIENTE_USERNAME` (por defecto `mesero_test`, `cajero_test` y `cliente_test`). k6 local no carga `.env` automáticamente. Las pruebas Cypress viven en el repositorio frontend.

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
