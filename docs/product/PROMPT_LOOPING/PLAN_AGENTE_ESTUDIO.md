# Estudio por conversación

## Objetivo

El equipo prepara, cotiza, escribe, corrige y comparte T&B en la conversación gestionada. Cada destinatario consulta sólo la edición que puede abrir. El recorrido de CI usa un proveedor simulado, PostgreSQL 17 desechable, Chromium y WebKit en dos anchos, equipo y dos roles de cliente.

## Progreso

1. Separar la publicación del fallo de PPTX. Reproducido el defecto de espacios entre tramos. La prueba de captura pasa con renglones mixtos y láminas desplazadas.
2. Conectar el contrato y los permisos de herramientas con el estudio guiado, las revisiones del libro, el tema por capas y la encuesta independiente.
3. Conectar la sesión gestionada, el chat y el recorrido. Verificar que las salidas del agente corresponden a los resultados de las herramientas y que la entrega, el retiro, la cotización y la reanudación respetan su alcance.

## Sorpresas y descubrimientos

La restricción de 0336 ya acepta una entrega con PDF y sin PPTX cuando los tres campos de presentación son nulos. Un fallo en esa última conversión no requiere cambiar el esquema.

## Registro de decisiones

El servidor autoriza al actor y comprueba el envío humano para publicar, compartir o gastar. Mantener la redacción, las reservas y los recibos que ya usa el estudio en línea. Los archivos del kit y los datos de encuesta no se envían al agente. Mantener la medición y las cifras de la encuesta por separado.

## Resultado y retrospectiva

Se registran las pruebas y los SHA de entrega en el traspaso al auditor. Los límites de esta tanda excluyen contrastes privados, imágenes y clips, llamadas pagadas, entornos remotos y aplicación manual de migraciones.
