# Sistema de Studio · 14 dic 2026

## Objetivo y alcance

Usar las piezas de la galería, los tokens y las reglas del documento 84 en toda la aplicación unificada. Conservar controles de servidor, autorizaciones, acciones, idiomas y contratos. Fuera de alcance quedan las rutas históricas, motor, workers, migraciones y ambientes. Usar datos simulados en las pruebas locales. La integración de cada PR corresponde al auditor.

## Progreso

1. #482 centraliza tokens y componentes e instala las guardias.
2. #483 y #484 aplican el sistema a Tópicos y Monitoreo. Se probó el cambio de periodo, red, filtros, orden y detalle con el armazón real.
3. #485–#501 cubren las pantallas siguientes, de Resumen a Alta, en el orden de las secciones de abajo. Fuentes (#488), Configurar tópicos (#489) y Contexto (#495) siguen en borrador por los estados pendientes que se detallan en sus apartados. Los PR posteriores contienen esos cambios por la forma de apilar ramas. Integrar en orden y resolver los borradores antes de avanzar sobre ellos.
4. La revisión de Tópicos detectó un detalle desactualizado tras corregir menciones. La prueba de navegador ahora incluye el orden por fecha y una segunda página de evidencia.

## Sorpresas y descubrimientos

Una capa puede estar visible para Playwright y tapada por el armazón. Verificar el centro de cada capa con elementFromPoint y desplazar el contenido principal antes de abrirla y al cerrarla.

## Registro de decisiones

Ramas acumulativas sobre f5e4ecc3, PR a develop. Se conserva el armazón y se cambian primero los componentes de interfaz. Medir CLS con PerformanceObserver en Chromium. Verificar por geometría en los motores sin esa API. Un control incompleto o una pantalla sin revisar queda en borrador.

## Resultado y retrospectiva

El inventario de excepciones bajó de 6664 a 6354 reglas heredadas y de 1029 a 819 controles crudos. Las guardias de navegador corren en galería, Tópicos y Monitoreo. Las demás pantallas se recorrieron localmente con armazón y respuestas simuladas, incluidos los flujos parciales documentados. La evidencia detallada por estado está en el traspaso local. El CLS de Chromium en los recorridos corregidos quedó por debajo de 0,02. WebKit se comprobó por geometría. Los tiempos de documento local no predicen la latencia de la base ni de la red.

### Avance del directorio y de la serie

El directorio comprimía grupos dentro de la celda desplazable. Reservar filas por contenido y comprobar scrollHeight. La tarjeta de detalle se salía de la pantalla con una miga larga aunque main tenía el ancho correcto. Comprobar la geometría de las tarjetas además del documento. Reutilizar durante el cambio de filtros la instantánea completa para evitar peticiones de detalle elegidas con datos viejos. Guardias en Chromium y recorrido local en Chromium y WebKit a ambos anchos. El mapa queda en resonancia hasta que el lector ofrezca postura.

### Monitoreo de marca

Se conservan los lectores y las preguntas. Se abre cada filtro dentro del armazón real, se mantiene el corte anterior mientras cambian los datos y se conserva el espacio de la fila al elegir país. WebKit y Node abreviaban septiembre de formas distintas. Usar el mismo formateador en servidor y navegador. Verificado con ambos motores a 390 y 1440. El siguiente paso es el resumen del equipo.

### Resumen

Mantener el resumen sólo para el equipo. El servidor elige los datos y envía componentes serializables a la tabla. Al importar desde el índice completo de UI, el build intentó crear contexto de iconos en el servidor. Importar por archivo en las páginas de servidor. Las rutas históricas no cambian. La siguiente pantalla es el índice de Menciones.

### Menciones

Combinar idioma, autor y tópico antes de paginar. Resolver la referencia pública de un tópico contra el mapa de la marca y volver a comprobar los derechos de cada texto. La comparación pide otra página de una fila y sólo conserva el total. La consulta ordinaria sigue sin consultar la pertenencia a tópicos. Reservar el alto de lectura del índice y el sitio de la selección cuando no hay resultados. Verificar con una búsqueda vacía después de navegar a la segunda página.

### Registro de menciones

Registro conserva lectura administrativa, revisión y acciones por lote. El ancho mínimo de la matriz se transmitía a la hoja y, a través de ella, a todos los filtros. Limitarlo a la región desplazable. Chromium 1440/390 con CLS 0,000026/0,01897, WebKit sin métrica. La pantalla siguiente es Fuentes.

### Fuentes

Reutilizar el recorrido del resumen, sin perder la comprobación de equipo del adaptador. La carga de recibos movía el formulario más de 300 px. La retícula y el espacio para el texto quedan reservados desde el primer cuadro. Se probaron las ramas de primera fuente, error de guardado y falta de espacio de trabajo. Mantener en borrador hasta cubrir el historial de importación y los diagnósticos con datos.

### Configurar tópicos

El selector de tema necesita claves estables incluso cuando cambia el nombre visible. Separar ambas propiedades en el selector existente. En la configuración activa, mantener las lecturas y los envíos en sus componentes originales. No pasar la navegación del lector a la entrada del equipo porque desactivaría los controles de proceso. La primera carga del formulario desplazaba las tarjetas inferiores, por lo que reserva categoría, léxico, umbral e intereses. Restan los recorridos con ejecución y el editor anterior.

### Encargos y detalle

Al leer el índice con descripciones largas, el nombre quedaba en segundo plano. Usar la lista con enlace de fila. El detalle agrupa preguntas por su sección y conserva el estado local durante el refresco. Los selectores de idioma, radios y casillas separan valores y etiquetas. Verificar estado archivado y fallo de la cotización sin llamar al proveedor. En pruebas de DOM simulado se acciona el control de formulario de Base UI y en Playwright la parte visible.

### Entregables

En la lista con selección automática el paso de una columna a dos partía títulos largos y desplazaba filas. Resolver la selección antes de pintar bajó el CLS de escritorio de 0,109 a 0,00009. Verificar perfiles separados y la respuesta conjunta de página y evidencia al cambiar periodo. El contrato de la lectura de Monitoreo no sirve de sustituto para esa respuesta.

### Preparar y publicar

Agrupar la autoridad, el estado y las versiones con la misma ficha y tabla. En la hoja el pie debe seguir enviando el formulario correcto. Se probó cambiando el importe entre la estimación y el envío y rechazando la petición en el transporte simulado.

### Accesos

Un nombre y correo largos junto a una cuenta suspendida comprimían la descripción hasta una palabra por línea. Los grupos de acciones bajan debajo en móvil. La prueba de render verifica el valor que realmente enviaría el selector de función además de los permisos en la lista.

### Configuración de marca

El primer render indicaba que el método no estaba disponible antes de empezar la lectura. Comenzar en carga y reservar las filas de la ficha redujo de 0,069 a 0,0023 el desplazamiento inicial en Chromium. Verificados el método híbrido y el camino clásico con transportes simulados.

### Contexto de marca

El selector largo de industria no tenía desvanecidos. La guardia lo encontró al abrir el catálogo con una lista real de opciones. Verificar también que teclado y puntero operen la opción que recibió el foco. Se mantiene separada la preparación clásica de contextos. Falta validar esa rama y su autorización previa en el panel heredado.

### Marcas

Marcas usa UiPage y una UiList de filas completas. Se comparte AppBrandList con la ficha del cliente. La paginación usa acciones desactivadas en los extremos. En tres páginas con 101 marcas, un perfil sin alta y un vacío verifiqué los enlaces, el destino de cliente a Lo que sabemos y la ausencia de alta para el lector. El nombre largo ocupa tres líneas a 390 sin chocar con Abrir. Al igual que en un índice de productos, la fila entera abre la ficha. La repetición de Abrir hace la lista algo más densa.

### Clientes

Clientes usa UiPage con el alta en la cabecera y UiList con nombre, marcas activas y enlace en toda la fila. Abrí las 50 filas sintéticas, incluida una cuenta sin marcas y los nombres legales largos. También probé sin cuentas. El recuento queda bajo el nombre, con un destino de toque amplio. El índice sigue sin buscador para directorios largos. Se conserva el alcance original.

### Detalle de cliente

La ficha de cliente usa UiPage junto con la misma AppBrandList que Marcas. La lectura simulada exige la organización solicitada. Probé tres páginas sobre 101 marcas, el vacío, los enlaces a marcas, el regreso y el alta. El título largo envuelve sin pisar las acciones en móvil. En la última página se mantiene la misma anchura aunque quede una sola marca.

### Equipo

El panel inferior a todo el ancho de escritorio obligaba a recorrer con la mirada un formulario de dos campos. La hoja lateral acota el ancho. En móvil, la vista de organizaciones necesitaba separadores entre cifras. Se comprobaron las cuatro pestañas, sus estados vacíos, las cinco hojas y las restricciones de edición del propio usuario.

### Configuración general

La acción de preferencia existente actualiza la cookie y revalida la raíz. Conservar ese único mecanismo y mantener el selector ocupado durante el envío. Se verificaron el envío de cada idioma, el fallo de la acción y el acceso administrativo al equipo.

### Alta

Mantener el flujo conversacional, incluida su recuperación, sin cambios. En el primer recorrido a 390 px se perdía el final de las conversaciones largas aunque la página no desbordaba. Corregido en el sistema con una guardia por columna. A 1440 el panel lateral usa el indicador de desplazamiento compartido. Cuatro recorridos completos con respuestas simuladas.

### Seguimiento de Tópicos

Reproducido el detalle obsoleto a ambos anchos. Incrementar la revisión de la vista general también en el detalle y vaciar las páginas anteriores. La captura posterior a guardar mostró un segundo problema en escritorio. Al permanecer en el mismo tópico, se regresaba al encabezado y la persona perdía el lugar. Añadida una aserción sobre la posición de la primera acción de evidencia. Tras corregirlo pasaron los cuatro recorridos en Chromium y WebKit a 1440 y 390. La prueba de CI verifica que desaparece la mención, se conserva el orden, se descartan páginas previas y el control sigue visible.
