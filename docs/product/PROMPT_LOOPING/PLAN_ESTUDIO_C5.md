# C.5 · La población y las citas del estudio

Desde origin/develop a3af86b0c, aislar las correcciones de publicación de #960 en codex/contratos-c5. En codex/estudio-c5 hacer que el corte nuevo siga a Studio, ordenar las citas por mercado e idioma, iniciar automáticamente y recuperar la pantalla solicitada al autenticar. Usar datos sintéticos y PostgreSQL 17 aislado, sin servicios reales, migraciones aplicadas a entornos, UAT, despliegues ni fusiones.

## Progreso

- [x] Revisar las dos tandas, la base integrada y los PR abiertos.
- [x] Probar y corregir los cinco puntos de #960 en un PR independiente.
- [x] Probar el corte y la prioridad de las citas sin alterar estudios existentes.
- [x] Probar el formulario, el aviso y las rutas de regreso.
- [ ] Verificar los PR, incluidos journey y los controles de navegador, y entregar en PROGRESO.md.

## Sorpresas y descubrimientos

La política de administración incluye 17 métodos además de los 99 protegidos por recurso. La creación de marca también devuelve la preparación. El límite de seis citas por dirección permitía que una cita de otro idioma desplazara a una del brief. El layout de marca carece de parámetros de búsqueda y podía ganar la carrera de redirección a la página.

## Registro de decisiones

Separar las respuestas de sesión de los cambios de estudios. Respetar el contrato de los estudios previos. Se conserva la lista inmutable de exclusión del estudio y se añade al recibo la regla de Studio y sus etiquetas. Sin una proyección del mapa se consulta la misma fuente de atributos y coincidencias que usan las pantallas. Entran las menciones que tratan el tema y las indeterminadas que nombran la categoría. La regla se fija también si el análisis amplía su léxico.

Se usa el idioma de edición y se reconocen códigos y nombres completos de países del brief en español e inglés. Si faltan, se toman los mercados del estudio. El orden afecta a la selección de ejemplos, nunca a las cifras. No hizo falta editar lib/study-agent ni reservar una migración. Sin sesión, el marco deja la redirección a cada página protegida, que conoce sus filtros y su ruta.

## Resultado y retrospectiva

El PR #967 cubre los cinco pendientes de contratos. La prueba sintética en PostgreSQL 17 pasó de cinco menciones admitidas a dos. El reintento conservó las dos originales. Se comprobaron las 23 páginas tanto con inicio de sesión como con renovación. Las pruebas están en signal-study-focus.postgres.test.ts, signal-study-evidence.test.ts, signal-studies-discard.test.tsx y app-routes.test.ts. El recorrido guiado ahora selecciona la revisión explícitamente. Consultar los controles, fallos y limitaciones de cada cabeza en la entrega del auditor.

### Seguimiento de CI de #968

El recorrido detectó que el chat reconstruía un corte sin la nueva regla. Ahora ambos caminos crean la misma identidad de población. Se comparan todos los campos de medición y se omiten únicamente idioma y países usados para ordenar las citas. La prueba de PostgreSQL comprueba que una regla distinta o un cambio de fechas impiden la reutilización. El chat también lee el mercado del brief.

Se completaron los dobles de sesión de escala y galería. Dos ejecuciones de la galería de Linux detectaron una etiqueta de marca recortada en el mapa de calor a 390 px. El componente de gráficos de historias reserva la altura de dos líneas para ese eje. Se mantuvieron las tolerancias originales del navegador.
