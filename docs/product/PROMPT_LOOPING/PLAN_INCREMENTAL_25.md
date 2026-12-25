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

### Manifiesto compartido

- En #966 el primer ensayo físico registró 100.100 filas nuevas en una preparación de 100 altas. La 0412 de esta rama conserva la tabla de raíces inmutable, guarda las correcciones de presentación aparte y expone el manifiesto lógico por workspace y revisión. Se acota la reconciliación a las cargas nuevas sólo cuando el intervalo del padre sigue intacto.
- La prueba de entrega sobre 98cfa3175 escribió 100 filas tanto en 100 mil como en un millón. Preparación tardó 76 y 263 ms. La prueba anterior de recálculo esperaba siete filas en el almacenamiento de la segunda revisión. Se comprueban ahora las dos altas físicas y las siete raíces lógicas, además de la igualdad de vista y lector para cada organización.
- La extensión debe buscar las altas por su clave física, sin expandir los manifiestos anteriores. Un plan con la vista completa tardó más sobre 100 mil que sobre un millón. La lectura de vectores también comprueba las claves de los activos en cada parte sellada.
- Desplegar todos los lectores de la vista antes de arrancar el nuevo escritor. Una vez guardado el primer manifiesto compartido, un lector de la tabla física omitiría las raíces heredadas. No volver a un lector anterior sin materializar previamente las revisiones necesarias.

### Extensión y atributos

- La prueba 115da04f1 escribió 100.100 elementos, resultados y atributos para un lote de cien. La nueva expectativa comprueba 100, 100 y 818 respectivamente. El manifiesto ya escribía sólo cien.
- Una extensión aditiva del manifiesto que parte de un padre completamente resuelto y sin recibos de intereses comparte los prefijos originales. El lector conserva las posiciones y los recibos. Un cambio de texto, retiro, error sin resolver o interés lleva a la reconciliación materializada. La escritura de una decisión sobre una raíz heredada fija su clave física para las claves foráneas y valida de nuevo su recibo.
- El escritor único de atributos conserva el valor anterior en el hijo directo cuando corrige un mapa anterior. La prueba de país comprueba que el hijo queda intacto.
- La instalación de las vistas de 0412 precede también a la actualización de los lectores de mapas y atributos. No mezclar versiones de los escritores. Falta medir el camino compartido con los disparadores de linaje activos.

### Publicación del corte y permisos

- En e1d1d8ab0 las escrituras del millón ya eran 100 elementos, 100 respuestas y 818 atributos. De 38.178 ms de entrega, 33.957 ms correspondían a publicación y 3.602 a lectura. La prueba de linaje y ambos recorridos encontraron que el alias de la consulta de ancestros era ambiguo con OLD en PL/pgSQL.
- Acotar la búsqueda de claves a los mapas de origen y registrar el prefijo resuelto en la selección. La corrección de una raíz heredada sólo puede fijar la misma clave con su recibo original. El contador de escritura de atributos cuenta las filas físicas.
- El resumen suma por fecha local y conjunto de etiquetas para conservar las intersecciones. Sólo almacena métricas de conversación con permiso. Un cambio de derechos obliga a revalidar el corte. Autor, evidencia, detalle y otra zona horaria mantienen el lector por raíz.
- Los disparadores de segmentos tienen nombres propios porque la verificación intermedia de 0402 ya observa los de pertenencia de 0317. La comprobación de cortes se conserva íntegra. El ensayo de entrega exige conservar una ficha anterior, equivalencia del resumen con el lector por raíz y con la reconstrucción, rechazo de otra organización y retiro por borrado o revocación.

### Resultado del recorrido de escala

- En el ensayo combinado de 3238006e3 en PostgreSQL 17, 100 altas y 718 correcciones tardaron 2.365 ms con 100.000 anteriores y 862 ms con 1.000.000. Se escribieron 100 elementos, 100 respuestas y 818 atributos en cada tamaño. Coincidieron la lectura diaria, la lectura por raíz, la reconstrucción y los retiros. El coste de publicación varió entre planes. Son observaciones aisladas, sin espera de colas ni de proveedor. Las tablas temporales no reproducen todos los disparadores.
- El control de la 0266 debe seguir rechazando la vista nueva como preimagen. Recuperar 0258 en una vista temporal y comprobar la única sustitución del manifiesto y los permisos del lector instalado. Durante la comprobación de 1.002 recibos, acotar cada lado de la unión a su mapa antes de cruzarlos. Mantener el plazo y el control de gasto de la prueba.
