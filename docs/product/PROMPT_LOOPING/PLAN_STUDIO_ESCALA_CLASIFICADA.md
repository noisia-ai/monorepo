# Studio con clasificación · 14 de diciembre

## Progreso

- [x] [Medición inicial de PostgreSQL 17](https://github.com/noisia-ai/monorepo/actions/runs/49479071743/job/152317795249) sobre e6116ad4, antes de cambiar lectores de e06ebfe8. Las cuatro páginas se renderizaron hasta el final del flujo de HTML con diez conexiones disponibles.
- [x] Escribir la migración 0320. Coordinar la revisión por espacio de trabajo con el consumidor existente, medir la escritura sobre copias y contrastar el resultado completo de las dos rutas de lectura.
- [x] Contrastar en [la segunda medición](https://github.com/noisia-ai/monorepo/actions/runs/49484359508/job/152335333251) y probar en ambos navegadores a 1440 y 390.
- [x] Preparar en la cola la apertura de Lo que sabemos y reducir los datos ordenados en los cambios de periodo. La comprobación de esquema migrado del PR vuelve a correr el ensayo y comprueba que la apertura usa el agregado. La tabla de la última ejecución queda en el PR y en el registro local del auditor.

## Sorpresas y descubrimientos

La ruta de Resumen llega por BrandOverview, getAdminBrandWorkspace y loadOverviewAnalysis. Su cabecera aún contaba una población operacional contra menciones. La consulta 2 hizo 102 000 búsquedas de pertenencia. Con la ficha 0319 vigente la 3 sólo apareció al medirla por separado. El lector por lotes del índice de marcas tampoco usaba ese recibo.

SignalV2WorkspacePage pide el resumen nativo para Monitoreo, la página de tópicos para Entregables y la población paginada para Menciones. Las dos primeras pagaban la consulta 5 incluso con un agregado conservado. La 1 de Monitoreo leyó 225 553 bloques, frente a 224 561 en el informe de UAT. La distribución por pregunta (4) corresponde a listening/metrics y a una herramienta del motor. Se mide por separado. No se modificó la clasificación.

| Página | Primera apertura en ms | Repetición en ms | Filtro en ms |
|---|---:|---:|---:|
| Resumen | 929 | 681 | Sin periodo |
| Entregables | 3276 | 2899 | 2423 |
| Lo que sabemos | 5929 | 5772 | 3417 |
| Menciones | 1149 | 1149 | 1357 |

No se reprodujeron los 34–50 segundos de Resumen. El fixture de cinco marcas reparte 520 000 menciones, 5,93 millones de respuestas, 2,39 millones de probabilidades y 1,3 millones de resultados de intereses. La marca principal tiene 102 000 raíces de septiembre a noviembre. Los textos y los recibos sintéticos ocupan menos que en UAT. La primera apertura conserva la caché del sistema después de la carga. La sesión, el idioma y el enrutador se simulan. La autorización y las lecturas de las páginas se ejecutan contra el esquema migrado. Se excluyen red, layouts superiores y autenticación externa.

## Registro de decisiones

- El ensayo vive en el conjunto de comprobaciones PostgreSQL existente. En una rama `codex/velocidad-escala-*` usa la carga completa. En los demás PR conserva las mismas comprobaciones a escala 1/500. Sólo funciona en la base desechable de CI.
- Mantener las pertenencias del mapa de clasificación separadas de la ronda final de escucha de 0317. Menciones sigue usando 0317 para filtrar por un tópico de escucha y 0319 para la población global importada. Un mapa seleccionado no debe desactivar esta última.
- Proyectar por raíz los datos que intervienen en los filtros, sin guardar el cuerpo de la mención. Recalcular los permisos temporales y la identidad del corte dentro de la lectura. Reutilizar las reglas de fechas, umbrales, derechos de uso, intereses y selección editorial. La evidencia se consulta sólo para los elementos elegidos.
- La escritura de 0319 no interviene en los resultados del clasificador. Con ocho inserciones y una pausa deliberada de 20 ms, los ocho lotes acabaron en 26 ms antes y después. Sobre la membresía de importación el mismo ensayo pasó de 26 a 169 ms. Para 0319 se propone registrar cambios por sentencia, comprobar la ausencia de pendientes al leer y hacer que sólo el consumidor actualice la revisión. En 0320 las invalidaciones nuevas ya se insertan de forma independiente. Un consumidor sólo retira los avisos visibles en su instantánea.

## Resultado y retrospectiva

En el primer intento con fichas, las aperturas de Resumen, Entregables y Menciones bajaron a 274, 452 y 502 ms. Lo que sabemos repitió en 1545 ms y filtró en 543 ms. El agregado vigente redujo la apertura a 89 ms. Por eso la cola también lo publica, con la misma clave de estado del lector. Los filtros agrupan por un número por hilo y conservan los identificadores originales únicamente en la entrada de la huella para mantener la equivalencia. Los 47 114 bloques temporales del primer plan motivaron separar ese cálculo de los demás ordenamientos.

Aplicar 0320 antes de desplegar lectores y consumidor. Permitir que la cola complete la primera construcción de las marcas. Si se vuelve al código anterior, conservar las tablas y la migración. Los lectores antiguos ignoran los nuevos datos. Verificar tras la promoción tanto las aperturas como el tiempo de reconstrucción por marca. El ensayo no mide la latencia de almacenamiento ni la concurrencia de una instancia remota.

En cf5ea315 el control adicional de apertura detectó un día distinto al solicitar UTC con un agregado guardado en la zona de la marca. La rama que permite mostrar una vista reciente mientras se actualiza también debe respetar la zona. El ensayo compara las dos series contra el cálculo sin caché y valida la zona devuelta.
