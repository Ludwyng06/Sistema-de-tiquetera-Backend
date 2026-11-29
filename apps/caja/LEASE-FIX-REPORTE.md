# Corrección del lease — 2026-11-29

Solo se modificaron `apps/caja/src/lease.service.ts`, `apps/caja/src/lease.service.spec.ts` y este reporte; sin commits.

- El resultado Lua ya se convertía mediante `Number(...)` y se comparaba con `1`; esa conversión se conserva.
- El watchdog deja de ejecutar step-down continuamente sobre nodos que ya son seguidores.
- Cada tick de seguidor consulta `caja:leader` y `caja:epoch`, actualiza leaderHint, el epoch de `/meta` y su métrica, sin ejecutar INCR mientras exista otro líder.
- Se conserva por separado el epoch de la última adquisición propia. Si hubo un step-down local pero Redis aún conserva esa misma tenencia, se exige una renovación Lua por propietario y otro catch-up antes de admitir escrituras, reutilizando el epoch existente. No se incrementa la métrica de failovers al recuperar la misma tenencia.
- Una adquisición nueva sigue usando SET NX PX y ejecuta INCR solamente cuando SET devuelve OK. Una tenencia desconocida o con epoch diferente no se recupera como propia.

Se agregaron cuatro regresiones Jest: diez renovaciones con reloj simulado y epoch estable (un SET y un INCR), seguimiento de epoch 14→20 por un follower, recuperación de una tenencia propia aún viva sin INCR y rechazo de una tenencia anterior cuando otro líder avanzó el epoch. Se conservan las pruebas de step-down, caída de Redis y vencimiento.

Validación: lectura del diff y formato con Prettier. Jest, TypeScript, build, lint y la reproducción con Docker/Redis real: **no verificado**, de acuerdo con la regla del proyecto que reserva la ejecución al orquestador. La causa concreta de los step-downs observados en Docker no se reprodujo en este trabajador; la interpretación numérica del Lua no era el defecto y el cambio cubre la pérdida del estado local frente a una tenencia Redis aún viva. El orquestador debe comprobar que el epoch se mantiene estable con el stack real y revisar por separado cualquier step-down causado por catch-up/divergencia o fallos reales de Redis.
