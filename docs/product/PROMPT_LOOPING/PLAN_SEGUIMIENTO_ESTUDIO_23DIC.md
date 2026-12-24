# Seguimiento del estudio y del descarte de borradores · 23 dic

## Objetivo

Cubrir cinco correcciones independientes del estudio tras #930 y separar el SQL del descarte de Fuentes tras #929. Cada rama parte de develop y puede entrar por separado. El trabajo de recuperación automática de la composición lleva su propio plan.

## Progreso

| Punto | Rama bajo codex/ | Evidencia reproducible |
|---|---|---|
| B1 | estudio-notas-por-lamina | En ambos idiomas, cambiar el orden y editar una lámina medía tres. La prueba de slide-notes exige medir sólo la editada, actualizar posiciones y retirar notas de reglas que ya se cumplen. |
| B2 | estudio-diagnostico-herramientas | tool-diagnostic diferencia fallos de referencia, base y tiempo de espera de los de render. Un error desconocido conserva un código genérico sin copiar texto privado. |
| B3 | estudio-periodo-sesion | Dos llamadas sumaban cuatro recorridos. tools.test exige uno incluso en paralelo y repite al cambiar la proyección. El ensayo STUDY_PERIOD_1M en data-readers.postgres mide dos llamadas con y sin reutilización, comprueba los límites y cuenta recorridos. |
| B4 | estudio-calendario | resolve.test comprueba que siguen tres meses donde sólo quedaban dos o ninguno. La serie histórica puede incluir un cuarto mes fuera del corte. |
| B5 | estudio-etiquetas | studio-boundaries impide importar componentes en el resolvedor. signal-display-text prueba el formateador real compartido. |
| A5 | fuentes-descarte-db | signal-acquisition-draft prueba la función extraída, el servicio, el conflicto de edición, los reintentos y la denegación. signal-mfp-connectors comprueba el descarte en el esquema migrado y revierte el cambio dentro del escenario de borrador. |

## Sorpresas y descubrimientos

Una revisión visual y una regla incumplida podían producir texto con el mismo prefijo. La posición cambia tras mover una lámina. El periodo podía consultarse dos veces desde una sola herramienta y una caché que guarda sólo resultados completos todavía permite lecturas paralelas duplicadas.

## Registro de decisiones

- Conservar hallazgos visuales estructurados por identidad y contenido. Volver a calcular las reglas cuando cambie el documento.
- Identificar el error en el punto de render. El diagnóstico interno admite sólo causas conocidas.
- Vincular la promesa de lectura al objeto de sesión del servidor. Revalidar permisos y derechos en cada llamada. La versión de la fila de proyección distingue reconstrucciones de un mismo mapa. Desechar las promesas fallidas.
- Recortar por fecha de cierre, sin inferirla del último valor positivo. Compartir el formato de etiquetas desde lib.
- Mantener en Studio la autorización y el recibo idempotente. Pasar la misma transacción a la base para adquirir el bloqueo y comparar espacio, estado, versión, revisión y huella.

## Resultado y retrospectiva

Las pruebas locales reproducen los defectos y verifican las correcciones de cada rama. Para comprobar el conjunto, consultar verify, journey y migrated-schema en el último commit de cada PR. En PostgreSQL 17 de CI, revisar el grupo data-readers.postgres del trabajo engine y el escenario draft de signal-mfp-connectors del trabajo remaining. Los tiempos son de un agregado sintético y no predicen el tiempo de composición completo. No se requieren credenciales de proveedor, cambios de esquema ni acceso a ambientes.
