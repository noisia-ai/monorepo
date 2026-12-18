# Salidas privadas · 18 de diciembre

## Progreso

1. Clip vertical. Partir de la edición sellada, validar con el contrato social y renderizar fuera de la transacción. Probar licencia, fidelidad, zona segura, caducidad y reproducción en dos navegadores.
2. Datos. Reusar las lecturas filtradas de Menciones y Tópicos. Validar permisos al pedir, procesar y descargar. Probar ambos formatos con cien mil filas y enlaces breves.

## Sorpresas y descubrimientos

El esquema de video, los fondos y la guía VIDEO.md viven en d2e30e66, la revisión del documento 83. La edición publicada ya conserva los textos, las cifras y las fuentes verificadas.

## Registro de decisiones

Conservar los contratos del kit en Studio y usar su Chromium aislado y FFmpeg. El informe sigue disponible aunque falle el clip. El acceso al clip se incluye expresamente al compartir una revisión. El audio parte apagado y se reserva por publicación antes de generar voz.

## Resultado y retrospectiva

Registrar el MP4, las capturas, el resultado de las pruebas y las necesidades del servicio en el parte del auditor. Ninguna prueba toca ambientes compartidos.

### Clip verificado en local

El MP4 de seis escenas usa H.264 a 30 fps durante 30 s. Studio requiere 0345, Chromium, las fuentes locales y FFmpeg con libx264 en PATH. La narración necesita una voz profesional autorizada y el tope y la tarifa por carácter del servidor. Se verificaron con dobles la reserva y la salida incierta. La comparación en el recorrido usa PostgreSQL desechable. El reproductor se probó en Chromium y WebKit en escritorio y celular. El enlace sólo incluye el clip al elegirlo y no puede recuperar una copia ya descargada.
