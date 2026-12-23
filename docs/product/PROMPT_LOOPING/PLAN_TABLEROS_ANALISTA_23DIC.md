# Tableros de marca del Analista

Objetivo. Desde una respuesta numérica guardar la consulta del lector, volver a leerla al abrir un tablero y pedirle al Analista una interpretación. El agente de estudios sigue a cargo de los entregables. Los cambios del brief se trabajan en un PR independiente.

## Progreso
Tras la integración de #870 y #876, la primera prueba contra PostgreSQL 17 local detectó las dos tablas ausentes. La suite está en infrastructure/db/study-book/data-boards.postgres.test.ts. Repetir en la base desechable del trabajo de PostgreSQL de CI una vez aplicadas las migraciones numeradas.

## Sorpresas y descubrimientos
El verificador incorporado por #721 buscaba una condición antigua de 0403. Se reprodujo en la base local y se alineó la comprobación con la migración integrada, en un commit común a ambos PR. No cambió el SQL instalado. 0404 está reservado. 0406 es la última migración de develop. El lector del Analista ya conoce los periodos relativos y las comparaciones de igual duración.

## Registro de decisiones
0407 crea dos tablas con RLS. La marca y el propietario proceden de la sesión y del workspace comprobados en la base. El equipo puede editar tableros de su marca. Un administrador de cliente con permiso de edición crea y edita sus propios tableros compartidos. Las demás personas de la marca los consultan. El periodo inicial son 30 días, con opción de respetar cada tarjeta. El número de versión impide aplicar un movimiento sobre una posición obsoleta.

## Resultado y retrospectiva
Las 8 pruebas PostgreSQL y las 135 de lectura, navegación, interfaz y contratos pasan. Una prueba de la navegación del cliente esperaba la lista previa sin Tableros. El recorrido en Chromium a 1440 y 390 pasó tras incluir StudyPage en el diccionario de marca y verificar la gráfica en canvas o SVG. Se usa la cuadrícula UiDashboardGrid existente en /ui. El agente simulado recibe las tres tarjetas en una sesión sin memoria ni herramientas. Las consultas que exigen acceso del equipo se muestran como no disponibles al cliente cuando su lector no las autoriza. El perfil se entrega para publicación por el auditor.

## Seguimiento
Repetir con bash scripts/journey/run.sh en CI. La entrega externa en PROGRESO.md reúne los resultados de CI y las capturas por navegador.

En WebKit a 1440 el primer movimiento desmontaba la cuadrícula completa y disparaba un error de ResizeObserver. Se mantuvo la cuadrícula al cambiar de versión y se renovaron sólo los editores. Los recorridos locales acotados al tablero pasaron en ambos tamaños con Chromium y luego WebKit. El cliente recibe dos cifras y una gráfica recalculadas. No se ignoran errores de consola ni de página.
