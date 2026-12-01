# Diagramas de arquitectura

Vistas para la sustentación: [modelo C4 de contexto, contenedores y componentes](C4.md).

Diagramas lógicos del despliegue definido en `docker-compose.micro.yml`. Cada contenedor de aplicación es una instancia; todas las dependencias de infraestructura son únicas en este Compose.

## Componentes y comunicaciones

```mermaid
flowchart LR
    UI["Ionic / Angular<br/>panel admin"] --> GW["gateway"]
    K6["Kit demo / k6"] --> GW
    GW --> MENU["menu × 2"]
    GW --> ORD["ordenes"]
    GW --> TQ["tiqueteras × 3"]
    GW --> CAJA["caja-1 / caja-2"]
    ORD --> TQ
    ORD --> CAJA
    ORD --> MQ["RabbitMQ<br/>exchange durable"]
    MQ --> WORKER["ordenes-cocina"]
    MENU --> REDIS["Redis"]
    TQ --> REDIS
    CAJA --> REDIS
    GW --> REDIS
    PROM["Prometheus"] --> GW
    PROM --> MENU
    PROM --> ORD
    PROM --> TQ
    PROM --> CAJA
    PROM --> GRAF["Grafana"]
    GW --> DB1[("PostgreSQL<br/>db_auth")]
    MENU --> DB2[("PostgreSQL<br/>db_menu")]
    ORD --> DB3[("PostgreSQL<br/>db_ordenes")]
    TQ --> DB4[("PostgreSQL<br/>db_tiqueteras")]
    CAJA --> DB5[("PostgreSQL<br/>db_caja_1 / db_caja_2")]
    WORKER --> DB3
    CAJA -. "replicación por peer" .-> CAJA
```

PostgreSQL tiene bases lógicas separadas, no servidores independientes. Prometheus raspa métricas de los servicios; Grafana consulta Prometheus.

## Secuencia de saga de orden

```mermaid
sequenceDiagram
    actor Cliente as Cajero / mesero
    participant G as Gateway
    participant O as Ordenes (orquestador)
    participant T as Tiqueteras
    participant C as Caja (líder)
    participant DB as PostgreSQL db_ordenes
    participant R as RabbitMQ
    participant W as Worker de cocina

    Cliente->>G: POST /api/ordenes
    G->>O: Validar identidad y reenviar
    O->>DB: Crear orden PENDIENTE y registrar pasos
    opt Pago con tiquetera
        O->>T: consumir (clave idempotente)
        T-->>O: movimiento / saldo
    end
    O->>C: pagar (clave idempotente)
    alt Pago aceptado
        C-->>O: pago confirmado
        O->>DB: Confirmar orden + insertar evento outbox (una transacción)
        O->>R: Publicar outbox con confirmación
        R-->>W: orden.confirmada
        W->>W: Insertar pedido idempotentemente y ack
        O-->>Cliente: Orden confirmada
    else Rechazo definitivo del pago
        O->>T: devolver consumo (compensación idempotente)
        O->>DB: Marcar orden COMPENSADA
        O-->>Cliente: Error/compensación registrada
    end
```

Si un resultado remoto es ambiguo por timeout, el orquestador conserva la saga y consulta/reintenta con la misma clave idempotente; no debe compensar un pago que quizá sí se completó.

## Failover de caja

```mermaid
sequenceDiagram
    participant A as caja-1 (líder)
    participant R as Redis
    participant B as caja-2 (seguidor)
    participant G as Gateway / cliente
    A->>R: Renovar lease con comprobación de propietario (cada 1 s, TTL 3 s)
    A->>B: Replicar operación con epoch y seq
    B->>B: Validar epoch/seq y persistir en su PostgreSQL
    B-->>A: Confirmación o error
    Note over A,B: Si el seguidor no responde, la caja puede continuar degradada; no hay garantía RPO 0 en ese tramo.
    A-xR: El líder cae o deja de renovar
    R-->>B: Expira el lease
    B->>R: SET caja:leader caja-2 NX PX 3000
    R-->>B: Lease adquirido
    B->>R: INCR caja:epoch
    B->>B: Preparar/capturar estado del peer y validar lease
    G->>B: Escritura de pago
    B->>R: Validar propietario, epoch y tiempo de validez
    B-->>G: Aceptar si sigue siendo líder
```

## Lock distribuido con fencing

```mermaid
sequenceDiagram
    participant N1 as Nodo A
    participant N2 as Nodo B
    participant R as Redis
    participant DB as PostgreSQL
    N1->>R: INCR fence:tiquetera:id
    R-->>N1: token 41
    N1->>R: SET lock:tiquetera:id A:41 NX PX 2000
    R-->>N1: OK
    N1->>DB: UPDATE condicional: saldo suficiente, versión actual, token > last_fencing_token
    Note over N1,R: Nodo A se pausa; su lock expira mientras la operación sigue viva
    N2->>R: INCR fence:tiquetera:id
    R-->>N2: token 42
    N2->>R: SET lock:tiquetera:id B:42 NX PX 2000
    R-->>N2: OK
    N2->>DB: UPDATE con token 42; guarda last_fencing_token=42
    N1->>DB: Escritura tardía con token 41
    DB-->>N1: 0 filas / rechazo: token antiguo
    N1->>R: Liberar lock solo si el propietario todavía es A:41
```
