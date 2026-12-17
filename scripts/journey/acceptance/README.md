# Comparar un estudio guiado con el estudio manual

Comando privado del auditor. Requiere Node 20, dependencias instaladas y `DATABASE_URL` de una cuenta con acceso de lectura. Usa la configuración TLS del entorno. No escribe en la base, llama a proveedores ni genera archivos en el repositorio. Usa una carpeta privada ya existente fuera de Git para informes y correcciones.

```sh
node scripts/journey/acceptance/study.mjs \
  --workspace "$WORKSPACE_ID" --study "$STUDY_ID" \
  --reference "$HOME/privado/referencia.json" \
  --out "$HOME/privado/primera.md"
```

El par de identificadores tiene que corresponder a un estudio guiado terminado. La transacción es de sólo lectura, con límite de diez segundos por consulta. El informe se crea con permisos 0600 y nunca sobrescribe otro. Es privado porque lleva nombres de motivos. No adjuntarlo a un PR.

## Formato y revisión

La referencia es una lista JSON o un CSV UTF-8 con cabecera, empezando por `clave`. Se usan únicamente `clave`, `nombre`, `direccion`, `capa` y `objetivo`. Las claves son únicas. Este ejemplo usa datos sintéticos.

```json
[
  {"clave":"A","nombre":"Tiempo de entrega","direccion":"trigger","capa":"personal","objetivo":"category"},
  {"clave":"B","nombre":"Espera de soporte","direccion":"barrier","capa":"psychological","objetivo":"category"}
]
```

1. El comando normaliza nombres, elimina palabras funcionales y reduce sinónimos en español e inglés según [motives.mjs](motives.mjs). Calcula Dice como dos veces el número de conceptos compartidos dividido entre la suma de ambos tamaños. Conserva un par si obtiene al menos 0.80 y es el mejor en ambos sentidos sin empate. Cada motivo participa a lo sumo una vez. Ni dirección, ni capa ni objetivo afectan la asignación.
2. Revisar los pares por significado. El vocabulario es finito y una coincidencia léxica no resuelve todas las paráfrasis. Dos motivos idénticos de competidores distintos pueden quedar sin par. Copiar el bloque JSON final del informe a un archivo privado y editar `key` con la clave del motor. `null` fija una ausencia. Quitar una fila permite recalcular su par. Las asignaciones explícitas se reservan primero. Una clave desconocida o repetida detiene la comparación.
3. Conservar los dos informes para distinguir el resultado automático de la corrección humana.

```sh
node scripts/journey/acceptance/study.mjs \
  --workspace "$WORKSPACE_ID" --study "$STUDY_ID" \
  --reference "$HOME/privado/referencia.json" \
  --matches "$HOME/privado/pares.json" --out "$HOME/privado/revisado.md"
```

## Criterio de aceptación

Se exige al menos 80 % **por separado** para impulso y freno, sin redondeo. Cada motivo manual de esa dirección cuenta una vez en el denominador, incluso si falta. El numerador usa la dirección dominante en la medición del motivo. Los empates con señal y la tensión aislada son mixtos. Sin señal no hay acierto. Los mixtos se informan aparte. Si falta una dirección manual no se puede acreditar el umbral. El porcentaje de acierto entre pares y el del libro propuesto se muestran por separado.

La cobertura incluye todos los motivos manuales. Se informa tanto el par encontrado en el libro como su presencia en la medición final. Los motivos apartados por falta de respaldo o evidencia se conservan como «sin medición» y no suman aciertos medidos. El informe lista los del motor sin par, incluso los ambiguos. Compara la capa del libro y la publicada con la referencia. En un estudio guiado la capa publicada puede conservar la decisión del equipo, así que no es un segundo juicio independiente. También compara el tipo de objetivo del libro y el predominante en `by_target` con el manual. El predominante usa todas las menciones del motivo, mientras la dirección usa las que tratan del sujeto. Los empates, las categorías ajenas al libro y la falta de datos no suman aciertos. El estudio sólo declara el tipo de objetivo por motivo, sin identificar un competidor concreto. El código de salida indica si se pudo generar el informe. El veredicto de calidad está en el Markdown.

## Verificación

`node --test scripts/journey/acceptance/*.test.mjs` usa datos sintéticos. El recorrido de CI ejecuta el comando sobre el primer estudio completo en PostgreSQL 17 desechable, comprueba las señales, modifica una correspondencia y prueba el aislamiento del espacio. Descarta los archivos al salir.
