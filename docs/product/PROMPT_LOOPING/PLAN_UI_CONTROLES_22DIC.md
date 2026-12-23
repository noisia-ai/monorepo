# Controles y estilos en Studio · 22 de diciembre

## Objetivo y límites

Resolver la revisión de #851 y #852, permitir varias publicaciones por marca y corregir los detalles de las pantallas ya integradas. Medir y corregir después los controles nativos, encabezados y estilos fuera del sistema. Trabajar en ramas de develop sin tocar motor, workers, Fuentes ni archivos de otros PR. Sin fusiones, llamadas pagadas, UAT ni producción. Presupuesto de ocho horas desde las 17:13 de Ciudad de México.

## Progreso

- [x] Leer GOAL_UI_CONTROLES_22DIC.md y REVISION_UI_851_865.md en el primer intento. Contrastar las ramas y los archivos con los PR abiertos.
- [ ] Rebasar y validar #851, seguido de #852. Verificar permisos, fechas, rutas de estudio y la guardia de consultas.
- [ ] Comprobar publicación, lectura y retirada por estudio en PostgreSQL 17 local. Conservar los enlaces anteriores. Coordinar las firmas con P3.
- [ ] Revisar edición del mapa, procesamiento, invitaciones, fechas y brief. Separar los cambios bloqueados por otras ramas.
- [ ] Ejecutar las guardias de navegador y código antes de modificar la presentación. Registrar cada archivo, ruta, rol, navegador y ancho.
- [ ] Corregir por área desde las piezas de la galería. Repetir la matriz de cuatro perfiles, Chromium y WebKit a 390 y 1440. Confirmar las guardias en CI.
- [ ] Verificar CI, PostgreSQL, navegadores y Journey por SHA en GitHub. Entregar los dos apartados de PROGRESO.md.

## Sorpresas y descubrimientos

El corte 0dc234464 incluye #855, #861, #862 y #865. El perfil de organización no tiene columna timezone. Hay consultas SQL anteriores en archivos de datos y rutas. Varios archivos señalados en la revisión coinciden con #555, #718, #785 y #870.

## Registro de decisiones

Se trabaja en el worktree aislado ui-pantallas-22, con PostgreSQL, Redis, identidades y proveedores de prueba descartables. Inventariar los PR antes de editar y repetir la consulta cuando cambien. Usar las pruebas del repositorio y guardar rojo, verde, capturas y enlaces en .data/codex/ui/controles22 del worktree uat-editorial-polling. El auditor conserva la integración.

## Resultado y retrospectiva

En curso. El cierre requiere evidencia de ambas guardias, excepciones justificadas y comprobaciones verdes por PR.
