# C.4 · Respuestas permitidas en Studio

La base es e465f0560 de origin/develop, en la rama codex/permitidos-c4. El objetivo es que cada lectura de Studio entregue sólo las propiedades que necesita el cliente. Usar datos sintéticos y PostgreSQL 17 aislado. No aplicar migraciones, conectar UAT, ejecutar proveedores, desplegar ni fusionar.

## Progreso

- [x] Leer las políticas de autorización y los PR abiertos. Inventariar los 99 métodos con autorización por recurso.
- [x] Reproducir fugas de campos nuevos, vistas operativas, recuentos de decisión, catálogo, resumen publicado y proporciones.
- [x] Aplicar contratos recursivos y recorrer los métodos con ambos roles de cliente y la vista previa. Probar controles positivos de equipo.
- [x] Validar la base de menciones incluidas en PostgreSQL 17 y las capturas a 390 y 1440 en Chromium y WebKit.
- [ ] Confirmar en el PR a develop todos los controles, incluido journey, y registrar sus enlaces en PROGRESO.md de auditoría.

## Sorpresas y descubrimientos

Hay doce métodos de sesión con permisos por recurso fuera del árbol de Signal. Además del GET, el catálogo se hidrata desde servidor. Las vistas gobernadas de marca, competencia, categoría y conjunto tienen su propio selector. Rechazar en bloque el parámetro view rompía consultas válidas. La prueba reproduce también ese caso y el del aviso de datos desactualizados para el equipo.

## Registro de decisiones

Mantener los permisos del servidor. La vista previa sólo puede reducir lo que se entrega. En las rutas antiguas sin identificador de workspace se usa la proyección de cliente si hay alguna vista previa activa. Los campos escalares no admiten objetos. Las listas proyectan cada elemento con su propio contrato. Los errores del lector tienen un contrato separado.

Al añadir una operación, declarar su salida en apps/studio/src/lib/data-os/client-contracts.ts y su caso en signal-client-routes.test.ts. Las variantes de lectura se registran en client-reader.ts o en el selector de vistas gobernadas. Una prueba separada recorre el JSON serializado y prueba propiedades inesperadas en cada nivel. Los contratos no se regeneran a partir de los lectores.

Mantener la consulta y el rótulo de las recolectadas. Las distribuciones explican el resto con «Sin señal clara». Las decisiones de cliente muestran su fase y las del equipo conservan los contadores reales.

## Resultado y retrospectiva

El primer pase local dio 111 fallos. Las pruebas de PostgreSQL usan sólo tablas temporales y filas sintéticas. Las de rutas ejecutan los manejadores con sesión y almacenamiento simulados, incluidos los casos de denegación. Para repetirlas desde apps/studio usar node --test --import tsx src/lib/data-os/signal-client-routes.test.ts y las pruebas de Studio de CI para PostgreSQL. Conservar en la entrega de auditoría el SHA, los controles del PR, las capturas y las limitaciones de la verificación.
