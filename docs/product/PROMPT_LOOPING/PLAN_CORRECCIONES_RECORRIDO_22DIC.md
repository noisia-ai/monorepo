# Correcciones y recorrido del 22 de diciembre

## Progreso

- El auditor integró #839, #848 y #853. En #850 ya se reprodujeron y corrigieron los cuatro hallazgos. Siguen las comprobaciones de #844 sobre develop. Cada hallazgo se reproduce con una prueba y luego se vuelve a ejecutar.
- Tras corregir los PR se ejecutará el recorrido en codex/recorrido-e2e. El informe de las dos entregas queda en el PROGRESO compartido.

## Sorpresas y descubrimientos

La marca y la organización carecen de columna de idioma. El alta conserva el idioma de la marca. La sede de la organización tiene país.

## Registro de decisiones

Usar PostgreSQL local aislado y proveedores simulados. Mantener separado el histórico de Fuentes del interruptor de recolección diaria. Las mejoras de retención y búsqueda ya integradas van en un PR pequeño aparte.

## Resultado y retrospectiva

Pendientes las comprobaciones locales y de GitHub, incluido Studio journey. No ejecutar en UAT ni fusionar.
