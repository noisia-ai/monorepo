# Integración del 20 de diciembre

## Objetivo y límites
Probar juntos los cambios de preparación, alertas, lectura, gasto y primera construcción en PostgreSQL 17 de CI. Sin ambientes compartidos, proveedores reales ni fusiones. El PR de ensayo no se integra. Los PR de entrega se integran por orden de ascendencia. Verificar con git merge-base --is-ancestor entre cabezas sucesivas.

## Progreso
Base 277ebd13e. Orden de las ramas #752 → #748 → #780 → #727 → #749 → #766 → #779 → #730. Seguimientos de #750 y #751 en una rama independiente. El ensayo debe sumar esa rama y lanzar verify, migrated-schema, journey y first-build sobre la misma cabeza.

## Sorpresas y descubrimientos
El cierre heredado carece de fecha final. La ausencia de un proveedor de telemetría en una réplica tampoco implica que se haya entregado un evento. La ruta del lector se revisa hoja por hoja. El shell ya conoce el actor, por lo que enviar mensajes desde los layouts evita renovar la sesión.

## Registro de decisiones
Usar 45 minutos de margen total para preparación. Reservar un envío ambiguo hasta tener comprobante del proveedor. Los trabajos de escritura descuentan las reservas antes de decidir cuántas secciones pueden hacer en paralelo. Comprobar indisvalid inmediatamente después de cada sentencia concurrente en el ejecutor de CI.

## Resultado y retrospectiva
La primera prueba a escala encontró que ordenar un millón de menciones con fechas nulas al final rompía el acceso por índice de 0369. Se conserva el orden original en dos lecturas acotadas y sólo se ordenan juntas las filas de la ventana. Se prueba el cruce por desplazamiento y por cursor, incluida la eliminación de la fila anterior.

## Cómo repetir y evaluar
Abrir un PR de ensayo contra develop con la octava cabeza más el seguimiento. En PostgreSQL 17 desechable, comprobar las tres particiones de postgres-suites y migrated-schema. Buscar REGISTRY_MILLION para los topes de Menciones y P5_ROOT_INDEX para la edición con y sin índice. Las comprobaciones de familias se hacen con estadísticas ausentes en el hijo y con reversión de cada experimento. Revisar en journey las dos sesiones, la reanudación, la pausa sin reintento, la revisión de mapa y los interruptores. Comprobar en first-build los siete relojes ordenados, el estudio de 100.000 raíces y la agregación local. Los tiempos de proveedor son simulados. El millón es una extrapolación. La entrega local reúne las cabezas, mediciones y enlaces. Este ensayo no publica cambios en develop.
