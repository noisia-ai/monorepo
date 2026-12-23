# Calidad de la composición de estudios

Base 8f496fb6b de develop. Rama codex/calidad-estudio-v11. El objetivo es usar el corte de la edición en lecturas, revisar y reparar una vez sin pedir aprobación, y comunicar sólo comparaciones que los datos permiten. Verificar imágenes, voz, historias y selección explícita de publicación.

## Progreso
- Revisados los lectores, la autorización de estudio y los PR en curso. Reproducir los ocho grupos de defectos con datos sintéticos. Ejecutar las pruebas de Studio con node --import tsx --test desde apps/studio en un entorno vacío. Para las pruebas de PostgreSQL usar sólo una instancia local desechable. Guardar capturas sintéticas de las láminas 3, 4 y 7 y de las dos primeras historias.

- Puntos 1 y 8 verificados. La prueba anual pasó de 53 a 1 200 menciones. PostgreSQL local pasó los 53 casos de lectores y la selección con dos publicaciones.

## Sorpresas y descubrimientos
El lector de motivos usa los límites del mapa si faltan fechas. La sesión compartida calcula en ese caso los últimos treinta días respecto a hoy.

## Registro de decisiones
- Usar el mismo mapa autorizado e intervalo local de la marca en ambos lectores. No modificar el motor, workers ni Fuentes. Los proveedores se simulan. La publicación del perfil corresponde al auditor.

## Resultado y retrospectiva
En curso. Registrar por punto pruebas fallidas, corrección, verificación y límites para el auditor en el registro local de progreso.
