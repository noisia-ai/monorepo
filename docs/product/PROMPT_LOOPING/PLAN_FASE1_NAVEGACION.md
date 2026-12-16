# Una sola navegación en Studio

## Objetivo y validación

Conservar el producto de lectura para clientes y el de operación para el equipo en una sola aplicación. La base autoriza cada marca y el catálogo de `app-navigation.ts` decide el acceso a cada sección. Mantener búsquedas, publicación, gobernanza, lector de estudios y enlaces con filtros. Usar datos ficticios y proveedores simulados. No aplicar SQL.

Desde la raíz ejecutar `corepack pnpm --filter @noisia/studio` para typecheck, lint, test y build y `corepack pnpm --filter @noisia/db test`. Ejecutar `node --test scripts/studio-ui-browser.mjs` y repetir con `STUDIO_BROWSER=webkit`. Comprobar las dos audiencias, teclado, ratón, toque y capturas en 390, 1440, 1920 y 2560 según el cambio. Revisar los checks del commit en develop antes de integrar.

## Progreso

1. Separadas las cinco pantallas compartidas y la gobernanza en `components/team-pages`. Galería en `/ui` con guardia de equipo y prueba de denegación a cliente.
2. Movidas las secciones y once direcciones anteriores. El catálogo agrupa seis entradas del equipo y cuatro de cliente. Preparar y publicar y el formulario de creación se ofrecen en Estudios al equipo. El Registro y las vistas gobernadas permanecen en Procesamiento.
3. Unificado el marco de pantalla, con preferencia individual, navegación móvil, panel opcional y medidas en los tokens. La prueba de toque descubrió dos diálogos abiertos al mismo tiempo. La hoja y el menú flotante son ahora excluyentes.
4. La última fecha con permiso de métricas ancla los treinta días civiles de Escucha. El mismo agregado de Panorama conserva la ventana y el periodo completo bajo los mismos permisos y decisiones. Fechas explícitas prevalecen al cambiar de pestaña. La prueba de escala compara respuestas completas con el lector directo.
5. Retiradas 32 páginas y 26 componentes antiguos. La revisión de estudios que sigue activa vive en Estudios y comprueba la última corrida de la marca. La prueba de direcciones salientes cubre todo src. El manifiesto de Next conserva las redirecciones.

## Sorpresas y descubrimientos

El flujo de galería ya invoca el script por nombre. El destino estaba en el montaje del navegador. El permiso actual de Personas es exclusivo del equipo, incluso para administradores del cliente.

## Registro de decisiones

Mantener los adaptadores de ruta mientras exista algún consumidor. El acceso a la galería se comprueba con la misma guardia de las otras pantallas internas. En la prueba se sustituye la sesión y se conserva la decisión de rol. Mantener el Registro en Procesamiento cuando las exclusiones no puedan representarse con el lector cliente.

## Resultado y retrospectiva

El primer cambio conserva los contratos de las pantallas. Las pruebas de montaje de acceso, ficha, alta y selección de menciones ahora comprueban las direcciones nuevas. Los dos motores mostraron un título repetido en Estudios. La lista conserva su etiqueta accesible mientras la página aporta el título. La limpieza reduce el CSS en 2 513 líneas netas y los controles crudos de 597 a 388. Las reglas congeladas bajan de 5 944 a 5 375. Se retira el envío de enlaces al deck eliminado. Se conservan los lectores con consumidores de API y las rutas construidas en tiempo de ejecución. La versión anterior del formulario de equipo deja de estar disponible si se apaga el alta conversacional.

Se probó con identidades sintéticas a 390, 1440, 1920 y 2560 en Chromium y WebKit. Se conservan las pantallas internas, pendientes de rediseño en fase 2. Quedan fuera las sesiones reales, el correo y la publicación de estudios.

### Revisión 2b

La selección de una mención explícita prima sobre el último mes. El calendario lee sólo extremos visibles, distingue un mapa vigente sin fechas y devuelve el estado temporal de Menciones si la base no está lista. Una falla al resolver Vistas gobernadas ya no esconde Procesamiento.

Al aprobar se refresca la misma página. Tanto el acceso como la revisión admiten los dos estados aprobados de la corrida actual para llegar al compositor. La consulta estratégica reside en db y exige coincidencia de espacio, corrida y corte. Se retiró el correo del enlace eliminado. La lista de marcas, Clientes y su ficha consultan el mismo interruptor que la página de alta. Hay 24 capturas sintéticas de estos accesos en Chromium y WebKit, con el interruptor activo e inactivo, a 390 y 1440. Queda sin ensayar publicar en un entorno compartido.
