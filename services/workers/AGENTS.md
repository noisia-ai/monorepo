# AGENTS.md — services/workers

R19 mantiene los consumidores y el motor. Lee AGENTS raíz, los documentos 78–80 y el contrato de cada cola en develop. El auditor despliega el worker y comprueba compatibilidad con Studio.

- Comprueba el registro efectivo en `src/index.ts`, las colas en `src/queues` y la implementación en `src/workers`. Los flags y nombres de cola deben coincidir entre productor y consumidor. Aísla Redis y storage en pruebas. Un consumidor de desarrollo conectado al Redis compartido puede retirar un trabajo real.
- Mantén idempotencia, leases, heartbeat del trabajo, permisos del actor y recibos antes del proveedor. Una respuesta incierta requiere conciliación antes de otro envío. Preserva los límites y la reanudación. La calidad se mide independientemente del costo.
- Sigue ADR 015 y la regla de juicio del AGENTS raíz. No codifiques preguntas metodológicas fijas en el worker. La configuración del estudio y la de Escucha son distintas.
- Revisa planes y estadísticas después de materializaciones grandes. Las pruebas locales sustituyen las llamadas pagadas y el almacenamiento. No imprimas credenciales ni contenido de menciones. El aviso de caída es opcional y se configura con NOISIA_WORKER_FATAL_WEBHOOK_URL.
- Ejecuta typecheck y test con `corepack pnpm --filter @noisia/workers`. Incluye db y query-engine si cambian contratos. Las pruebas con el esquema migrado corren en CI.
