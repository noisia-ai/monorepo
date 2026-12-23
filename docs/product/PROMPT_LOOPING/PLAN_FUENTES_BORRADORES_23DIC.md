# Fuentes y los borradores pendientes de Búsquedas

## Objetivo y alcance

Revisión de #866 del 23 de diciembre. La aprobación debe activar Fuentes incluso cuando alguien dejó un borrador. Conservar las conexiones diarias al configurar importaciones antes o después del brief. Usar exclusivamente datos sintéticos, proveedores simulados y PostgreSQL desechable. La rama codex/recorrido-e2e cubre los dos órdenes sobre #906 y codex/fuentes-borrador-vencido contiene el arreglo de producto. Ambas parten de develop.

## Progreso

- [x] Rebasar el recorrido conservando tableros y la verificación de 0403. Exigir un plan humano vigente antes de la aprobación del equipo y cuatro redes antes y después de configurar importaciones tras la aprobación del cliente.
- [x] Reproducir la espera en la aprobación, la recuperación del worker y el cambio de ficha de marca. Cubrir un borrador con y sin plan vigente y las búsquedas reales que crea el conciliador de Studio.
- [x] Conservar el contenido descartado, numerar los sucesores y cerrar el borrador manualmente con la versión, la revisión y la huella que vio quien confirmó.
- [x] Abrir el borrador sin intentar crearlo otra vez. Publicar con la validación de siempre, confirmar el descarte y explicar el conflicto en español e inglés.
- [x] Recuperar el brief aunque una edición más reciente esté abierta. Evitar que la publicación de una versión anterior sustituya al plan nuevo.
- [ ] Verificar los dos PR en GitHub Actions y entregar los enlaces y resultados en PROGRESO.md.

## Sorpresas y descubrimientos

El plan humano se encuentra en signal_acquisition_plans. El registro de signal_source_plans nace con la revisión aprobada. Se verifican ambos momentos. El orden inverso perdió las cuatro conexiones antes de #906. La prueba inicial de recuperación con un borrador vencido encolaba cero capturas. Una vez corregida la espera, la creación de búsquedas tras el descarte chocaba con la unicidad de slot_version. Tanto la versión del plan como las de sus búsquedas son únicas en todo el espacio.

## Registro de decisiones

La migración 0408 agrega el estado discarded. Conserva consultas, autor y revisiones sin atribuirles una publicación. Una transición de descarte sólo permite escribir el estado, el responsable y la fecha de cierre. Los números de versión se calculan con el historial completo. Las consultas se heredan sólo del plan vigente. Se mantiene el orden de bloqueo de trabajos, cuentas y plan.

Si el borrador es anterior a la aprobación o a la versión de marca, Fuentes lo cierra en la transacción que prepara el plan. El worker recupera también aprobaciones antiguas sin un plan de Fuentes. Si el equipo abrió el borrador después, el worker difiere la restricción de un solo borrador únicamente mientras crea y publica su propia versión y la vuelve a comprobar dentro de la transacción. El borrador humano sigue disponible para consultar y copiar sus cambios. Si ya hay una publicación posterior se debe partir de ella para publicar de nuevo.

## Verificación y resultado

Aplicar las migraciones desde cero en PostgreSQL 17 local con el comando db:smoke:migrations de @noisia/db. Ejecutar las pruebas signal-mfp-connectors y signal-mfp-source-locks en la base desechable de CI. El job journey ejecuta journey-providers.mjs y journey-acquisition-draft.test.tsx. En #866, ejecutar además bash scripts/journey/run.sh chromium y bash scripts/journey/run.sh webkit. Revisar que cada aprobación termine con las cuatro redes y 56 menciones. El estado de CI por commit queda en la entrega del auditor.

## Retrospectiva

La prueba de un borrador vacío aisló la espera. La prueba con consultas y un segundo borrador detectó la colisión de versiones que habría impedido continuar en una marca existente. Mantener ambas pruebas en las siguientes revisiones de Fuentes.
