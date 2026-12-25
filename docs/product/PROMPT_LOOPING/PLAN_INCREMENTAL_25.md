# A.15 · Incorporar sólo lo nuevo

## Objetivo y comprobación

Sobre una escucha all_roots_v1 completa, incorporar 100 raíces a 100 mil en menos de cinco minutos sin espera del proveedor. Contrastar el trabajo con un millón y comparar resultados con recomputación completa. Sólo PostgreSQL 17 desechable de CI y proveedores sintéticos. Verificar por separado la revocación, el retiro de una raíz, nuevas entradas durante el cálculo y la corrección de metadatos.

## Progreso

1. Reproducir la carrera entre la escritura y la publicación y la espera acumulada. Comprobar con dos conexiones que un cambio concurrente impide confirmar un corte incompleto.
2. Preparación y vectores. Separar las causas de invalidación y priorizar lo faltante sin perder autorización, presupuesto ni recibos.
3. Extensión, atributos, escucha y hechos. Comparar por etapa con las dos poblaciones, incluyendo la publicación en los lectores.

## Sorpresas y descubrimientos

El consumidor ya aplazaba el mapa de Studio durante la clasificación pero intentaba reconstruir hechos por cada página. En la prueba de diez conflictos y un turno libre sólo alcanzaba dos intentos.

## Registro de decisiones

Mantener REPEATABLE READ. Un 40001 indica que se debe elegir un nuevo corte. Los fallos operativos conservan el retroceso exponencial. No cambiar el criterio de autorización ni el perfil del vector.

## Resultado y retrospectiva

El resultado requiere los enlaces de CI y tiempos por corte publicados en cada PR. Separar los tiempos de SQL de las esperas de cola y del proveedor.
