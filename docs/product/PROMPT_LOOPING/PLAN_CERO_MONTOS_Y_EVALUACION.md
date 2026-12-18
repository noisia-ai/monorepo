# Contratos del alta, consumo y evaluación · 17 de diciembre

## Progreso
Desde 7268a7a4a trabajar por separado en el contrato del alta, el lector mensual, las vistas operativas, los recibos y el evaluador. Cada PR se valida contra develop con pruebas sin red y la base efímera de CI. El auditor publica perfiles y aplica la migración posterior a 0342.

## Hallazgos y decisiones
El brief guarda competidores como texto. Aceptar listas en la frontera y conservar el almacenamiento de la plantilla. Tratar el país como metadato opcional y mantener la pista limitada al mensaje humano. La evidencia se registra antes de proponer los valores. Nunca utilizar el saldo restante como estimado del alta.

## Resultado y retrospectiva
El recorrido debe verificar propuestas con procedencia antes del envío de la persona y contrastar el evento con la cotización efectiva. La entrega de cada rama y los resultados de CI se anotan en PROGRESO.

### Seguimiento del 17 de diciembre

Las cinco ramas parten de la misma base. El #662 corrige el alta, el #663 aísla el estado mensual, el #664 limita el JSON operativo, el #665 corrige recibos y entrega con la 0343 pendiente de aplicación y el #666 incorpora la simulación y el ejecutor real para el auditor. Para retomar, revisar el último commit de cada PR y los resultados de verify, migrated-schema y los recorridos que correspondan. Antes de la evaluación real, el auditor publica el perfil de alta y actualiza el lock.

Al simular dos identificadores distintos para una misma cotización, el evento sumaba el doble. La identidad de la cotización se conserva por turno, paso, alcance y revisión incluso si se interrumpe la lectura. Pasaron 1,910 pruebas locales de Studio con siete omisiones. La simulación del evaluador produjo 60 conversaciones y 120 veredictos sintéticos. La calidad de la prosa queda pendiente de la evaluación real.
