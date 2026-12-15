# Relleno de Studio tras 0320

## Progreso
- Reproducir antes de tocar el lector y el drenador de 2d6e5750. La rama codex/velocidad-relleno-uat activa catorce marcas intercaladas y reinicia el servicio desechable de PostgreSQL 17 del runner. Verificar parámetros y registrar cada fase, la sentencia más larga y los planes de la primera marca. Se conserva la caché del sistema operativo.
- Comprobar recuperación de facetas armadas por un worker anterior, prioridad, retroceso, diagnóstico y equivalencia de lectura. Medir de nuevo las cuatro páginas. No operar entornos.

## Sorpresas y descubrimientos
El prefijo de la sentencia cancelada aparece en rebuildPlainImportFacts y refreshStudioMap. El constructor de 0317 empieza con las pertenencias de escucha. Comparar el destino del INSERT antes de atribuir una cancelación.

## Registro de decisiones
La misma prueba corre antes y después. Los cuatro pasos tienen su propia transacción. Medir tiempo de trabajo por marca sin espera entre ticks, separado del tiempo del calendario. El consumidor existente usa una sola conexión por transacción.

## Resultado y retrospectiva
En curso. Entrega y mediciones en el PR y en el registro local del auditor.

[Prueba roja 2ee5c6b6](https://github.com/noisia-ai/monorepo/actions/runs/49646508555/job/152907326163). Tras reiniciar PostgreSQL 17, la construcción de 0317 tardó 16,598 s en el INSERT. El SELECT de facetas tardó 17,505 s y su recibo 594 ms. El INSERT de signal_import_root_facts terminó cancelado por 57014 a los 600,001 s. No había llegado a refreshStudioMap. El worker anterior omitía esta sentencia si había mapa.

Se permite al planificador usar los índices de menciones durante la construcción. Los permisos, el algoritmo del hash y los lectores de pantalla se mantienen. Se cambia la comprobación de importaciones incompletas por un conjunto de raíces y se elimina el calentamiento de arranque. Una lectura sin ficha solicita reconstrucción y las filas vencidas se retiran al final. La semilla repara facetas aceptadas por un worker anterior sin digest de derechos, cobertura o avisos. Los reintentos esperan de 1 a 64 minutos y ceden a trabajo nuevo. Sólo se registran mensajes fijos de Postgres, junto con SQLSTATE, paso, marca y espacio.

[Contraste c64016cd](https://github.com/noisia-ai/monorepo/actions/runs/49652518288/job/152928894453). El plan anterior del registro estimaba 12 y 101 filas en dos CTE sin índice unidos por bucle. El nuevo INSERT usó el índice 102 000 veces en 1,275 s y el cálculo de facetas pasó a 1,873 s. En cambio 0317 con bucles tardó 352,673 s, con 37 532 716 lecturas temporales. El INSERT de 0320 con bucles agotó los 600 s. Se conserva la exclusión de bucles sólo en esas dos construcciones, con índices disponibles. La apertura de Monitoreo vuelve a los ajustes del worker.

[Ensayo 1559bd3f](https://github.com/noisia-ai/monorepo/actions/runs/49659070523/job/152952395781). Las 14 marcas completaron el relleno en 164,241 s y abrieron las cuatro pantallas. Con índices y sin bucles, el INSERT de 0320 bajó de 600 s con cancelación a 7,487 s. Restablecer bucles para la apertura costó 68,363 s adicionales. Se extiende el ajuste local a esa lectura, que forma parte de la misma transacción. No se cambia ninguna configuración de sesión ni lectura de pantalla. La comprobación registra el máximo por sentencia y por paso.
