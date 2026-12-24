# Seguimiento de Fuentes · Maps, borradores e idioma

## Progreso

Partimos de develop después de #929 y #866. El punto 9 se envió por separado en #937 con la 0409. El punto 5 se trabaja en otro cambio. En esta rama se reprodujeron y corrigieron, en orden, los puntos 7, 1, 2, 3, 4, 6 y 8. Los resultados remotos se registran en PROGRESO.md, sección «Para el auditor · seguimiento A».

## Sorpresas y descubrimientos

El paso de Maps superaba la autorización. El adaptador devolvía falso porque faltaba la ubicación y la corrida se cerraba con scope y cero intentos. El adaptador ya resuelve lugares y solicita reseñas por identificador. El idioma de la conversación puede ser distinto al del mercado.

El worker puede recuperar una aprobación sin publicar la edición humana. El panel debe distinguir esa recuperación de la espera inicial y dejar de mostrar el aviso cuando se cierra el borrador.

## Registro de decisiones

- Mantener las comprobaciones de autoridad y los sellos. Usar el mercado de la revisión aprobada si Maps carece de ubicación manual. Recuperar una vez cada término y ventana rechazados antes del primer intento, con la versión actual y los límites habituales. Avisar al equipo si la búsqueda sigue bloqueada.
- Reservar la 0410 para retirar los permisos de ejecución y fijar el esquema de la guardia. También se comprueba en el verificador de publicación.
- Reutilizar la clave de descarte mientras el panel siga abierto. En conflictos se permite sólo texto localizado, sin mostrar la respuesta del servidor.
- Interpretar el código de región, la etiqueta de idioma y los nombres de país en español e inglés. Si el mercado no determina un idioma único, conservar el idioma anterior. Los nuevos pasos usan la revisión aprobada sin reescribir corridas selladas.

## Resultado y retrospectiva

En PostgreSQL local con proveedores simulados, repetir signal-mfp-connectors.integration.test.ts, signal-mfp-continuous.integration.test.ts y source-discovery.test.ts. En Studio ejecutar scripts/journey-acquisition-draft.test.tsx y scripts/journey-source-history.test.tsx. Las pruebas detectaron la ubicación ausente, el reintento omitido, la función pública, los estados confundidos, dos claves para la misma operación, un 409 indistinto y la selección de inglés en México. El comentario de inyección de Monid y la casilla de rebase se comprobaron con aserciones de texto. No se modificaron entornos compartidos ni se hicieron compras.
