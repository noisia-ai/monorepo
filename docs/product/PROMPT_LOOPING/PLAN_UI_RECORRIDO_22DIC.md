# Recorrido de Studio del 22 de diciembre

## Objetivo y verificación

Detectar las pantallas que impiden completar una tarea, los controles del navegador sin tratamiento y las diferencias de presentación. Corregir primero los bloqueos mediante componentes registrados de Studio. Separar en ramas de develop los cambios de estudios, ajustes y consumo, equipo y cliente, brief y alta, marca y escucha, y tópicos y menciones. El auditor integra cada PR.

Para reproducir, usar la instalación fijada de pnpm, las identidades sintéticas y los proveedores simulados de scripts/journey. Probar localmente con PostgreSQL y Redis desechables. Las sesiones de equipo, administrador de cliente y lector deben conservar sus permisos reales. Usar Playwright a 1440 × 900 y 390 × 844 en Chromium y WebKit. Comparar la misma ruta y estado antes y después, con especial atención al foco, a la longitud de las etiquetas, al desplazamiento, a la legibilidad y a la ausencia de datos internos. Conservar la evidencia fuera de Git en ui/LISTA_PROPIA.md y los índices de capturas de la entrega local. Las cifras monetarias sólo corresponden al consumo del equipo.

Ejecutar las pruebas específicas de cada defecto, comprobar el registro, los tipos, lint, la suite de Studio y la compilación. Cuando se toquen rutas, comprobar también db. Verificar la galería, el esquema migrado y journey sobre el commit enviado a cada PR. Dejar los cruces con otras ramas para el auditor. El sitio, los proveedores reales y el motor quedan fuera.

## Progreso

- Se inventariaron las rutas y los archivos con cambios de otros PR. Se inició un entorno aislado para la línea base.
- Se contrastaron las 33 entradas del informe con 60 rutas y estados locales, incluidos una marca vacía, un lector y la simulación de cliente. Se guardaron capturas a ambos anchos en los dos motores.
- Se aislaron las ramas de Estudios (#851), Marca y Escucha (#852), Equipo y Cliente (#854), Tópicos y Menciones (#855), Brief y Alta (#856) y Ajustes y Consumo (#857). La ruta de historias pertenece a #843.
- Se verificaron localmente los permisos de la lista y del detalle con clientes reales de prueba y la vista previa. Se añadieron pruebas para la localización, el reintento del alta, la moneda y las rutas.

- Pasaron las doce combinaciones locales de historias con una publicación sintética y los ocho ejercicios de apertura del editor de consumo y funciones. La revisión de las capturas añadió un selector compacto para ajustes de marca y un resumen para la selección múltiple de subindustria.

## Sorpresas y descubrimientos

- El ejemplo de estudio combina la página autenticada y una segunda petición dentro de un marco. Las pruebas deben verificar el documento que se ve dentro del marco.

- Los topes y la página de Consumo figuraban en los PR de rendimiento. Git confirmó que ambos archivos eran idénticos a develop. En journey se cambiaron únicamente los selectores del ejercicio de topes y organizaciones ya presente en develop.
- La fecha del servidor y la del teléfono pueden pertenecer a días distintos. El directorio espera a conocer la zona de la persona antes de mostrarla.

## Registro de decisiones

- La línea base procede del mismo commit de develop para todas las áreas. Se usarán ramas independientes cuando una misma pantalla contenga piezas de varios dominios.
- Se conservan las pruebas de permisos y privacidad. La captura de áreas protegidas usa los mismos guardias que el producto.

- Se contrastaron los cambios de las páginas de ajustes con el ancestro común de #730 y #785. Los dos accesos al estilo se añadieron en develop después de esa bifurcación. Se integraron en las pestañas de marca y el encabezado de cuenta sin tocar los cambios de procesamiento.

## Resultado y retrospectiva

Las pruebas de área pasaron localmente. Para repetir la comparación visual conjunta, copiar los archivos de Studio de cada rama en un directorio desechable partiendo de develop, aplicar sólo sus diferencias y compilar con los dobles de identidad, red y proveedores de journey. Revisar en particular el acceso directo sin permisos, el borrador no publicado, el texto de origen del editor de tópicos y el importe exacto al abrir el editor de topes. Conservar cada rama independiente.

La tabla de la entrega local en PROGRESO.md registra la CI por commit, las capturas antes y después y las superficies reservadas. Los cambios del procesamiento de fuentes, las reglas del motor y las rutas de otros PR se mantienen fuera de este corte.
