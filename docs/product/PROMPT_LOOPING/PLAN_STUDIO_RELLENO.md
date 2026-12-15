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
