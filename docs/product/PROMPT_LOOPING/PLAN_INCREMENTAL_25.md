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

## Ensayo integrado del 25 de diciembre

- #955 conserva el aislamiento de publicación y evita que los conflictos de escritura prolonguen la espera. #956 preserva el corte y prepara los huecos de caché. #958 acota la escucha y registra las raíces afectadas. #962 conserva los hechos publicados y recalcula los atributos afectados. #963 prueba siete cargas y el paso al próximo corte.
- #964 comprueba el conjunto, con el mismo orden de migraciones y todos los grupos de CI. Una ronda de descubrimiento completada también cierra la escucha del mapa. Al contar sólo las pasadas independientes, el recorrido se atascó en la tercera carga.
- PostgreSQL 17 con tablas temporales y datos sintéticos. Al cambiar 100 raíces en 100 mil y un millón, la resolución de atributos tardó 11 y 14 ms. La publicación conservó todas las fichas anteriores y tardó 36 y 234 ms. La prueba comparó las cifras, las etiquetas y el contenido de cada ficha con una reconstrucción, incluidos los casos de revocación y borrado.
- La prueba de cobertura detectó dos lecturas completas incluso con el recibo anterior. Se acotó la búsqueda de texto y vector por clave. La extensión conserva las claves físicas de resultados que validan los disparadores de linaje. La copia de un millón de filas sigue siendo una operación dependiente del histórico.
- El tiempo conjunto se obtiene de la salida A15 delivery total del trabajo delivery. Incluye preparación, reserva de pendientes, extensión, respuestas deterministas, atributos, publicación y lectura autorizada. El ensayo no reproduce las esperas del planificador ni el transporte de un proveedor. Comprobar la paridad y los dos tamaños antes de aceptar los tiempos.
- Una corrección de idioma y país de 718 menciones entre cargas obligaba a resolver 100.100 textos. El ensayo de visibilidad exige resolver sólo 100 y comprobar las 718 fichas y el manifiesto completo. El intervalo sellado de 0411 invalida la reutilización ante cambios de autorización, inclusión o texto.
- El disparador 0286 actualizaba coincidencias sin cambios al insertar los elementos heredados. La prueba de extensión con disparadores reales detectó la escritura tanto en la coincidencia como en el registro de cambios. La 0412 conserva el bloqueo de política y materializa sólo las coincidencias ausentes. Las correcciones de texto siguen el camino de 0353.
