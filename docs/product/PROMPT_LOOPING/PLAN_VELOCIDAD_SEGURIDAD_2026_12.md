# Studio antes de producción · 14 de diciembre

Partir de 7911a672 en ramas independientes. El auditor integra contra develop. Sin proveedores, despliegues, datos reales ni aplicación manual de migraciones.

## Progreso
- A. Medir seis aperturas y tres cambios de periodo con 100 000 menciones en PostgreSQL 17. Reducir consultas y revisar veinte aperturas concurrentes. Validar transiciones en Chromium y WebKit con ratón y toque.
- B. Contrastar sesión de API, transacciones administrativas, EXECUTE de public y lectura cliente de análisis con el documento 79.
- C. Comprobar títulos, calendario canónico y texto de muestra.

## Sorpresas y descubrimientos
El pool parte de tres conexiones. Resumen pide el directorio de marcas y Registro hidrata colecciones que descarta. Fuentes ya pide una identidad reducida. El acceso de sesión de API ya exige estado activo.

## Registro de decisiones
Medir llamadas físicas al cliente pg, incluidos control de transacción y permisos. El primer acceso de cada lector comparte el proceso y los buffers del servidor. El cronómetro excluye el proveedor de identidad, el render y la red del usuario. El corte importado no tiene clasificación pagada. El ensayo se ejecuta al final de los checks del esquema desechable.

## Resultado y retrospectiva
Recoger STUDIO_READ en postgres-suites (remaining). Metas de 2000 ms en primera lectura, 1000 en repetición y 500 en filtro. Documentar por separado lo que sólo se probó con respuestas sintéticas en navegador.

## Actualización del 14 de diciembre

### Progreso
- Referencia de CI en ba05e26e, con PostgreSQL 17, 100 000 menciones visibles, un archivo terminado de una fuente y permiso de lectura. Se usa el mismo filtro de fechas en ambos recorridos. En el escenario sintético las fechas cubren la población entera.
- La sesión y las lecturas de marca y workspace se reutilizan dentro del render. Resumen pide las colecciones en una consulta y sólo calcula el estado de análisis que presenta. Registro carga sólo su encabezado y pide las filas visibles después de ordenar las claves.
- La migración 0319 y el consumidor de la cola preparan las facetas internas y el recibo del corpus. Las lecturas exigen la revisión actual y el recibo exige la misma zona horaria. Al faltar un cálculo válido se consulta el original. La marca temporal del recibo es la observación del cálculo. CI reconcilia conteos y campos, cambia el nombre de una fuente dentro de una transacción y comprueba la invalidación antes de deshacerla.
- En ramas separadas, #515 vuelve a comprobar al administrador bajo bloqueo, #516 retira permisos de ejecución y #517 separa la vista de cliente del procesamiento. #518 corrige las celdas ocultas y #519 aísla las actualizaciones visuales y corrige el título duplicado del flujo HTML.

### Sorpresas y decisiones
- Registro dedicó 10 492 ms a facetas y 4 811 ms a la página en paralelo. Sólo precalcular facetas dejaba una primera apertura lenta. Se mantiene la consulta original para cursores, selecciones de sujetos, otras métricas y ordenaciones distintas. Para volumen por fecha descendente se hidrata como máximo una página y un elemento de continuidad con el filtro original en la misma instantánea.
- Reunir todas las lecturas del encabezado sin cambiar el plan llevó Resumen a 2 881 ms en caliente. Se desactiva JIT sólo en la transacción de lectura correspondiente y se incorpora el recibo a la ficha. La sesión, el permiso y la vigencia de los derechos se comprueban en cada lectura.
- El pool comparte un límite por proceso. El planificador de pg también pone entregas de conexiones ociosas en su lista interna para el siguiente turno. La prueba distingue esas entregas de la espera por saturación. Ajustar NOISIA_STUDIO_DB_POOL_MAX por réplica en función del presupuesto de conexiones.
- Un DOM hidratado ocultaba el segundo título de Menciones y Entregables. Se comprobó el flujo completo en App Router. Se probaron Chromium y WebKit a 1440 con ratón y 390 con toque, con respuestas locales. La cadena de ejemplo indicada por el auditor no apareció en el árbol versionado.

### Salida operativa
El auditor debe comprobar el rol efectivo de Studio y del worker antes de la 0318. Usar los scripts de inventario y de verificación del #516. Aplicar 0319 antes de desplegar el lector y el consumidor. Esperar a que los workspaces con datos tengan built_revision = revision para medir el estado precalculado. La primera construcción y la consulta en vivo durante una invalidación pueden superar la meta. El ensayo no cubre un arranque físico del servidor, latencia de red, clasificación pagada ni importación sostenida concurrente.

### Segunda medición y ajuste de filtros
En a83a3edc las seis lecturas en caliente estuvieron entre 13 y 868 ms. El periodo seguía tardando 757 ms en Lo que sabemos y 770 ms en Menciones. Aunque 20 accesos de marca no encontraron espera, 20 aperturas completas llegaron a seis solicitudes en espera.

La misma revisión de 0319 conserva las raíces de la importación antes de clasificación. La ficha no incluye texto. El lector comprueba de nuevo el permiso del actor y la huella vigente de licencia, retención y procedencia en la misma instantánea. Ante cualquier diferencia, el lector en vivo conserva la autoridad. Tampoco se utiliza para un mapa clasificado. Se compara la respuesta completa de ambos lectores y se repite con prueba de derechos desactualizada. El presupuesto por proceso sube a 32 para absorber el trabajo paralelo de 20 aperturas, con reducción configurable por réplica.

El informe de entrega y el PR incluyen los tiempos finales de STUDIO_READ por fase y el identificador de la ejecución de CI. Para repetir, usar el job postgres-suites (remaining) con PostgreSQL 17 en GitHub Actions.
