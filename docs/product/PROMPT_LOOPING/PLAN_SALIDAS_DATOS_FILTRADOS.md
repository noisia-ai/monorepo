# Datos de la conversación visible

## Progreso

Menciones y Tópicos permiten pedir CSV o XLSX. El worker de Data OS recoge el encargo de 0346, comprueba el acceso, recorre la selección por lotes de mil y guarda el archivo privado. Se requiere desplegar el worker y Studio después de aplicar la migración. La integración y las migraciones de ambientes compartidos quedan a cargo del auditor.

## Sorpresas y descubrimientos

La búsqueda híbrida de Menciones ya deja un recibo de orden. El worker puede reutilizarlo sin volver a consultar al proveedor. Si la selección ya no coincide, la persona debe refrescar la lista. El permiso para editar el mapa también admite concesiones de comentario. La exportación exige más.

## Registro de decisiones

- El equipo con acceso al workspace y el rol exacto client_admin con concesión admin en su marca pueden pedir un archivo. La vista previa de cliente no ofrece exportación. Se vuelve a consultar la autoridad al preparar y al entregar. Una concesión ajena, vencida o revocada no sirve aunque se conserve la firma.
- La selección usa el periodo actual y los filtros de pantalla. Tópicos respeta el grupo y el tópico elegidos en la URL. Los agregados del archivo cuentan las filas con derecho de evidencia. Pueden diferir de cifras de pantalla que también cuenten derechos de métricas sin permiso de texto.
- El cliente recibe como máximo el fragmento visible en el lector correspondiente y las preguntas activas. La dirección individual y sus conteos siguen bajo la regla interna de Monitoreo.
- La columna de tipo distingue menciones, conteos por etiqueta y raíces por opción. El CSV neutraliza fórmulas. XLSX escribe el texto como cadenas y los conteos como números.
- El enlace firmado dura como máximo 90 segundos. La descarga requiere la misma sesión de usuario y workspace. El archivo caduca en cinco minutos y el worker retira los vencidos. Un trabajo pendiente vence a los veinte minutos. La implementación admite 500 000 menciones y archivos de hasta 64 MiB. Si se exceden, se rechaza el resultado entero.

## Resultado y retrospectiva

El serializador se prueba con 100 000 filas por formato. El recorrido local de ambas pantallas guarda y lee archivos en Chromium y WebKit, a 390 y 1440, con servidor simulado. En PostgreSQL de CI se verifican la selección, la entrega, la firma y los cambios de derechos. Para repetir, correr las suites de Studio, worker y db, y los casos Filtered download de scripts/studio-ui-browser.mjs. Registrar el resultado de CI en PROGRESO.
