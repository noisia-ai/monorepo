# Cadena de la primera importación · revisión del 19 de diciembre

## Progreso

- [x] Separar las esperas y la recuperación de recibos de los rechazos que ve el equipo.
- [x] Concesionar aunque falten tiempos, limitar la escucha y preservar importaciones posteriores.
- [x] Cubrir los cambios con el recorrido de Procesamiento y la integración signal-mfp-first-build en PostgreSQL desechable.
- [ ] Verificar el resultado de ambos en el PR antes de entregar al auditor.

## Sorpresas y descubrimientos

La regla de 0283 rechazaba hasta una admisión automática de clasificación con autorización. La lista de 0294 tampoco distinguía la escucha. La consulta anterior elegía el primer espacio sin tiempos y lo dejaba primero indefinidamente.

## Registro de decisiones

0367 conserva una fila por espacio, un recibo de despacho estable y códigos traducibles. 0380 limita la excepción a la clasificación v2 con concesión, actor, llave y política de la misma operación. La escucha tiene permiso independiente y requiere tope. No se activan permisos existentes. Se mantiene el tamaño del pool compartido para que una réplica con cuatro sesiones y una numérica quepa junto a diez de Studio en el último presupuesto de quince documentado.

## Resultado y retrospectiva

Para reproducir, usar el trabajo de esquema migrado de CI y el recorrido de Studio. Comprobar que el segundo espacio avanza, que tras perder un recibo se reutiliza la llave y que el equipo ve la pausa por delante del estado de preparación. No inferir latencias del proveedor a partir de los ejecutores simulados. El auditor aplica las dos migraciones en orden y configura la política por espacio.
