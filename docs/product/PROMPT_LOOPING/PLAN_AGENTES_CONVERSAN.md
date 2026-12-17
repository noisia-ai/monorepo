# Agentes que conversan · 17 de diciembre

La meta es completar un estudio en conversación, corregirlo, publicarlo y consultarlo con los permisos del destinatario. Los seis perfiles se actualizan a partir del lock de #637. El auditor aplica versiones y migraciones. Las pruebas de esta serie usan datos sintéticos y servicios simulados.

## Progreso

- Se abrieron #638–645 para la revisión de #626–636. Las ramas de propuestas diferidas y descripciones incluyen el cambio del que dependen (#639 y #642 respectivamente).
- Consumo en revisión. Aplicar 0341 y después 0342 al desplegar. Desde 0342 el desglose mensual se computa sobre los recibos nuevos. El historial de la página cubre también periodos anteriores y se consulta aparte.
- Sigue el alta con pistas de la persona, las instrucciones de trabajo, la separación de texto y evidencia, la autoridad, el análisis de archivos y la evaluación comparada.

## Sorpresas y descubrimientos

Las sesiones informan centavos acumulados. Las notificaciones pueden repetirse y una herramienta puede haber terminado cuando se pierde su respuesta. Hay que identificar cada efecto y guardar su resultado antes de devolverlo. Un cambio del 17 de diciembre retiró los importes de la experiencia también para el equipo.

## Registro de decisiones

El estudio usa el servicio de redacción directamente. Fuentes reserva por revisión. La medición guarda la diferencia de cada turno y su máximo reservado. Si falta un importe se indica pendiente. Los eventos se guardan en la misma transacción que el recibo y conservan su UUID al reintentar la entrega después de una respuesta de Studio. Se envían hasta 25 por visita con configuración completa. Una interrupción deja expirar la reserva en dos minutos. La falta de tráfico pospone el envío, sin afectar la consulta interna. Los perfiles y versiones sólo corresponden a operaciones de agentes. Las llamadas directas del motor pueden carecer de perfil, usuario, marca o modelo. Los registros sin actor se quedan en la base. No se inventan identidades.

## Resultado y retrospectiva

Para comprobarlo, ejecutar typecheck y test de Studio y db y revisar el recorrido de CI con Postgres desechable. El recorrido abre la aplicación en ambos motores a 1440 y 390, recorre los tres perfiles y guarda capturas. Verificar la ausencia de importes incluso en la hidratación, los recibos de Consumo y el envío simulado. La evaluación con proveedores reales queda para el auditor.
