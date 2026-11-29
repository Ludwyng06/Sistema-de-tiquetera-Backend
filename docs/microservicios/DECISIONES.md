# Decisiones técnicas

Estas ADR resumen el diseño de la demo y sus compromisos. No implican disponibilidad de producción ni que una sola máquina equivalga a alta disponibilidad.

## ADR 1 — Monorepo NestJS

- **Contexto:** cinco aplicaciones comparten contratos, autenticación, métricas y utilidades.
- **Decisión:** mantenerlas en un monorepo NestJS con un `package.json`, `libs/common` y builds independientes por aplicación.
- **Alternativas descartadas:** repositorios separados por servicio; un único proceso monolítico.
- **Consecuencias:** dependencias y convenciones se coordinan en un solo cambio y se reutiliza código. El despliegue puede construir cada app por separado, pero un repositorio o una canalización común no aísla por sí solo los equipos ni las fallas.

## ADR 2 — Cinco servicios y fronteras

- **Contexto:** separar los dominios de entrada, catálogo, órdenes, saldos y caja para ilustrar escalado y fallas parciales sin cambiar las rutas que consume Ionic.
- **Decisión:** `gateway` concentra autenticación, enrutamiento y operaciones; `menu` gestiona catálogo y mesas; `ordenes` coordina órdenes y cocina; `tiqueteras` gestiona saldo y movimientos; `caja` registra pagos y cierres. El consumidor de cocina corre aparte usando la aplicación `ordenes`.
- **Alternativas descartadas:** dividir por cada entidad o mantener toda la lógica dentro del gateway.
- **Consecuencias:** hay cinco límites de despliegue, no seis dominios de negocio: cocina es un worker del dominio de órdenes. Hay llamadas de red, más configuración y puntos de integración que depurar.

## ADR 3 — Base de datos por servicio

- **Contexto:** los servicios deben tener propiedad clara de sus datos sin compartir escrituras entre dominios.
- **Decisión:** usar una base lógica distinta por servicio (`db_auth`, `db_menu`, `db_ordenes`, `db_tiqueteras` y bases de caja por nodo); las réplicas de un mismo servicio comparten su base lógica.
- **Alternativas descartadas:** una base y esquema común con escrituras cruzadas; una instancia física por servicio para la demo.
- **Consecuencias:** se evita acoplar las transacciones de negocio entre servicios y se separa el esquema. En el Compose todas las bases viven en **una sola instancia de PostgreSQL**; no hay réplica ni aislamiento de disponibilidad o recursos a nivel de servidor.

## ADR 4 — Lease Redis con epoch para liderazgo de caja

- **Contexto:** dos nodos de caja necesitan acordar quién acepta escrituras y rechazar un líder antiguo.
- **Decisión:** adquirir `caja:leader` con `SET NX PX`, renovar y liberar comprobando el propietario, y asignar un epoch creciente en Redis. El nodo valida su lease antes de aceptar escrituras y de promoverse.
- **Alternativas descartadas:** elección Bully, que requiere detección/mensajería entre procesos y no ofrece por sí sola fencing de escrituras; Raft, más complejo y fuera del alcance de la demo.
- **Consecuencias:** el mecanismo es sencillo de observar y hace failover cuando el lease expira, pero Redis es un punto único y no es un consenso tolerante a fallas. Sus expiraciones dependen del reloj del servidor Redis; el host debe sincronizar NTP. No se debe afirmar alta disponibilidad del coordinador.

## ADR 5 — Lock Redis y fencing para consumo de tiquetera

- **Contexto:** varias réplicas pueden intentar consumir a la vez el mismo saldo; un lock vencido no debe permitir que un proceso pausado escriba tarde.
- **Decisión:** obtener lock Redis con TTL y token creciente, y condicionar el `UPDATE` en PostgreSQL al token de fencing, versión y saldo suficiente. La liberación comprueba el propietario.
- **Alternativas descartadas:** confiar solo en el TTL del lock; serializar toda la operación con `SELECT FOR UPDATE`.
- **Consecuencias:** Redis reduce la contención entre nodos y el token protege la escritura frente a un dueño obsoleto; PostgreSQL conserva la comprobación final atómica. Se añaden dependencia de Redis y complejidad de reintentos, TTL y manejo de conflictos; el token no vuelve Redis redundante.

## ADR 6 — Saga orquestada en lugar de 2PC

- **Contexto:** crear una orden puede consumir tickets, cobrar en caja y publicar el pedido para cocina, con bases de datos independientes.
- **Decisión:** `ordenes` orquesta los pasos, guarda estados y claves idempotentes, y ejecuta compensaciones explícitas (devolución o reembolso) ante fallos definitivos.
- **Alternativas descartadas:** 2PC entre PostgreSQL y servicios remotos; una transacción distribuida implícita.
- **Consecuencias:** se conserva autonomía de cada servicio y se puede reanudar una saga, pero aparecen estados intermedios, latencia y compensaciones que deben ser idempotentes. Una compensación no borra que el efecto inicial ocurrió.

## ADR 7 — Outbox transaccional y RabbitMQ

- **Contexto:** el estado de una orden confirmada y su evento para cocina no deben divergir por una caída entre el commit y la publicación.
- **Decisión:** guardar el evento outbox en la misma transacción que el estado de la saga, publicarlo luego a RabbitMQ mediante exchange/cola durables y hacer ack manual; cocina deduplica por identificador.
- **Alternativas descartadas:** publicar solo después del commit sin outbox; hacer que cada solicitud espere una transacción distribuida con el broker.
- **Consecuencias:** la publicación se puede reintentar y la cola conserva trabajo si cocina no consume. La semántica es de entrega al menos una vez: un crash tras confirmar el mensaje pero antes de marcar la outbox puede duplicar publicaciones; la deduplicación del consumidor es necesaria. RabbitMQ también es una instancia única en el Compose.

## ADR 8 — Caché de menú con generación

- **Contexto:** lecturas de menú repetidas pueden servirse desde Redis, pero no se deben reutilizar entradas anteriores a una escritura.
- **Decisión:** las claves incluyen `menu:generation`; una escritura incrementa la generación antes y después de ejecutarse. Las lecturas en curso no pueden llenar la generación nueva con datos viejos; las entradas expiran a los 30 segundos.
- **Alternativas descartadas:** invalidar cada clave conocida o confiar únicamente en TTL.
- **Consecuencias:** invalidar cuesta una operación Redis y evita enumerar claves; entradas de generaciones antiguas quedan hasta expirar. Redis se convierte en dependencia de las lecturas cacheadas y su disponibilidad afecta el servicio.

## ADR 9 — Gateway con circuit breaker y rate limit

- **Contexto:** la app cliente debe tener una entrada estable y la caída de una réplica no debe causar reintentos ilimitados.
- **Decisión:** `gateway` valida JWT, enruta por dominio, balancea instancias sanas, reintenta GET y aplica circuit breaker por instancia (abre tras cinco fallos seguidos o al menos cinco fallos de diez) y límite por IP. La ventana del rate limit es fija de un segundo.
- **Alternativas descartadas:** exponer cada servicio a la app; reintentar cualquier método o dejar llamadas sin límite.
- **Consecuencias:** simplifica el cliente y acota parte de la presión, pero añade un salto y concentra entrada y control en un gateway. El rate limit en memoria es local al proceso, no un presupuesto global distribuido; con una sola instancia de gateway no protege frente a saturación de toda la máquina.
