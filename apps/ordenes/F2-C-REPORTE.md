# F2-C — caja y ordenes

Constructor: ChatGPT (trabajador de Orca). Rama conservada: `microservicios`. Sin commits. Solo se editaron `apps/caja/**` y `apps/ordenes/**`.

## Archivos

- Caja: `src/app.module.ts`, `src/entities.ts`, `src/lease.service.ts`, `src/caja.service.ts`, `src/controllers.ts`, `src/lease.service.spec.ts`, `src/caja.service.spec.ts`.
- Órdenes: `src/app.module.ts`, `src/entities.ts`, `src/domain-client.ts`, `src/ordenes.service.ts`, `src/kitchen.service.ts`, `src/controllers.ts`, `src/ordenes.service.spec.ts`, `src/kitchen.service.spec.ts`, este reporte.
- Los dos `main.ts` conservan el bootstrap común con `/api` (sin excluir las rutas internas).

## Entrega y decisiones

- Caja usa `SET caja:leader nodeId NX PX 3000`, renovación Lua cada segundo, epoch de Redis, vigilancia de vencimiento cada 50 ms y comprobaciones de propiedad antes de admitir, antes del commit y antes de responder. Una renovación fallida produce step-down. La promoción espera catch-up; una historia divergente impide promover/escribir.
- `pagos`, `caja_log`, `caja_state`, `cierres` e `idempotency_keys` son locales a cada BD de caja. Pago, respuesta idempotente y log se guardan en la misma transacción, serializada con advisory lock. El índice parcial permite un solo pago COMPLETADO por orden.
- El importe viene de la orden/pedido consultado al servicio de órdenes, se compara con el solicitado y el vuelto se calcula en centavos. Se conservan los aliases antiguos `pedido_id`, `metodo_pago`, `monto_efectivo` y las rutas fecha/pedido/cancelar.
- Cada pago nuevo intenta replicar sincrónicamente antes de responder. Los fallos de red permiten continuar con métrica degradada; un proceso periódico recupera por secuencia. La comparación SHA-256 canoniza `seq + operacion`; excluye el epoch del transporte porque catch-up puede reenviar operaciones antiguas bajo el epoch actual. La respuesta original de la operación conserva su epoch original.
- Timeout de réplica de 500 ms para que un peer caído no consuma todo el timeout HTTP interno predeterminado. Las brechas de secuencia se rechazan y recuperan; no se sobrescribe una historia divergente.
- Órdenes calcula precios desde menú, copia la fórmula de bandeja/sopa/completo de la referencia y guarda precios de productos en el snapshot. Una comida principal de un cliente con tiquetera consume un ticket; los consumos de una misma tiquetera se agrupan. Una sola tiquetera usa exactamente `orden:{id}:consumo`; múltiples tiqueteras requieren el sufijo `:{tiqueteraId}` para no colisionar claves. Pago usa exactamente `orden:{id}:pago`.
- Saga con pasos, intentos, error, respuesta y fecha persistidos. El paso de confirmación y su outbox se guardan en una misma transacción. Los rechazos definitivos compensan; un timeout/5xx tiene resultado incierto y queda PENDIENTE para recovery con la misma clave (no devuelve tickets de un pago que pudo haberse confirmado).
- Cancelación persiste su intención, reembolsa y devuelve consumos en orden inverso. Recovery al arrancar y cada cinco segundos, usando un advisory lock de sesión por orden para impedir dos ejecutores simultáneos. No se habilita recovery en el worker exclusivo de cocina.
- Exchange topic y cola durables se declaran antes de publicar, mensajes persistentes y confirmaciones mediante RabbitClient. Outbox con `FOR UPDATE SKIP LOCKED`; confirmación acotada a 2 s. La entrega puede repetirse tras un crash: la PK de `cocina_pedidos` deduplica antes del ack manual. Prefetch 10; consumidor únicamente con `COCINA_CONSUMER_ENABLED=true`.
- Rutas internas bajo `/api/internal`, exclusivamente `InternalTokenGuard`; clientes con `internal:true`. Sin JWT de servicio. La proyección `GET /api/internal/ordenes?mesaId=&estado=` devuelve mesa, estado y mesero `{id,nombre}`. Caja también usa las lecturas internas de órdenes y pedidos para validar importes.
- Los estados públicos de órdenes conservan objetos `{id,nombre}`, además de exponer `estadoSaga`. Se ofrecen IDs UUID estables mediante `/ordenes/estados`. Las respuestas de cliente filtran sus clientes y omiten el plan interno de consumos.
- Pedidos conserva CRUD y filtros. No permite cambiar los importes/cliente de una orden ya gestionada por saga mediante PATCH; observaciones sí se pueden editar. Borrar un pedido cancela primero la orden para compensar sus efectos financieros.

## Dependencias de integración (no se editaron fuera de estas carpetas)

- Common necesita exportar/proveer `InternalTokenGuard` y aceptar `InternalRequest.internal` para inyectar `INTERNAL_TOKEN` y eliminar Authorization. Se observó que el constructor responsable agregó ambos durante este despacho; integración ejecutable: **no verificado**.
- Tiqueteras debe exponer `GET /api/internal/tiqueteras/cliente/:id`, `POST /api/internal/tiqueteras/:id/consumir` y `/devolver`. Se observaron los aliases en su controlador nuevo; ejecución conjunta: **no verificado**.
- `INTERNAL_TOKEN` debe estar configurado igual en los servicios. Caja lee `ORDENES_URL`, con fallback `http://ordenes:3000`; órdenes lee `GATEWAY_URL`, con fallback `http://gateway:3000`, para el nombre mínimo del mesero por el GET público actual.
- El filtro común elimina campos adicionales como leaderHint; caja incorpora un filtro local específico para conservarlo. No requiere modificar common para funcionar.
- El readiness común exige Rabbit disponible: durante una caída del broker, revisar con el orquestador si desea retirar órdenes de la rotación o permitir crear contra outbox; este despacho conserva el contrato de readiness.

## Límites del contrato y validación pendiente

- **RPO 0 no puede garantizarse durante modo degradado** si se pierde el líder y su BD antes de recuperar al seguidor: el contrato exige seguir aceptando cuando el peer está caído. Con réplica sana se espera su confirmación antes de responder. Tampoco se afirma protección ante pérdida simultánea de ambas bases o pérdida del contador persistente de Redis.
- Las comprobaciones de lease y epoch implementan el mecanismo acordado; la garantía ante pausas arbitrarias entre la última comprobación Redis y el commit de dos BDs independientes requiere validación de caos y límites del modelo de fallos.
- BD nueva requiere `DB_SYNC=true` para la demo o migraciones administradas por el orquestador. No se generaron ni ejecutaron migraciones.
- Se escribieron casos Jest de elección, step-down, vencimiento, epochs, pago idempotente, replicación, modo degradado, catch-up, saga feliz, compensación, cancelación repetida, recovery de pago/cancelación y caída de Rabbit con outbox.
- Build, TypeScript, lint, Jest, migraciones, Docker, k6, failover real, 1.000 usuarios y flujos Ionic: **no verificado**, por prohibición explícita del despacho. Solo se leyó/revisó el código y se aplicó formato con la API de Prettier; no se ejecutó ningún build/test/lint/install.
- La calificación y aprobación corresponden al orquestador tras ejecutar sus comprobaciones.
