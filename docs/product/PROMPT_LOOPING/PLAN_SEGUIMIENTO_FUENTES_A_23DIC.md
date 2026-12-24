# Seguimiento de Fuentes del 23 de diciembre · permisos de Monid

## Progreso

- [x] A9, en codex/fuentes-licencia-monid desde develop. Reproducir en PostgreSQL la licencia de alta y la preexistente, y en Studio el aviso al cliente.
- [x] Versionar la licencia y sus vínculos, ajustar altas, separar el aviso de equipo del catálogo del cliente y comprobar la proyección en el recorrido.
- [ ] Verificar los trabajos remotos del PR, incluidos journey y los dos navegadores. Los resultados por revisión se anotan en PROGRESO.md, sección «Para el auditor · seguimiento A».

El resto de la revisión sigue por separado en orden 7, 1, 2, 3, 4, 6 y 8. El traslado del SQL del descarte se coordina aparte. Todo el ensayo usa bases locales desechables y proveedores simulados.

## Sorpresas y descubrimientos

Las licencias y vínculos activos son inmutables. El contrato valida el hash de la licencia al activarla y exige que el vínculo señale políticas activas. El recorrido anterior esperaba que las cuarenta menciones del proveedor carecieran de evidencia y usaba doce originales manuales con país conocido.

## Registro de decisiones

0409 conserva los usos ajenos al cambio, las ventanas y la distinción entre fuente y lote. Solo cambia la referencia de conexiones que coinciden con el vínculo y su sello anterior. Conserva el historial de intentos y los controles de autorización. Conviene terminar las capturas en vuelo antes de aplicar el cambio pues un sello anterior deja de autorizar una nueva lectura. La proyección pendiente se regenera mediante el mecanismo existente.

El recorrido exige evidencia en las 52 raíces y coteja doce candidatas por motivo, incluidas las de Monid, con los originales. Ambos navegadores devolvieron doce en vez de las seis anteriores. El país del mercado único no filtra las citas. Se comprueba MX para la importación manual y la ausencia de país para las publicaciones sin región. El catálogo de lectura omite el aviso incluso durante la hidratación.

## Resultado y retrospectiva

Para repetir, ejecutar la suite de conectores en PostgreSQL local migrado con los casos legacyLicense y multiple, las suites de menciones nativas, reader-messages y backup, y scripts/journey/run.sh chromium y webkit. En rojo faltaban los tres usos en ambos casos y se filtraba el aviso en los dos idiomas. En verde se valida el hash, la conservación del historial, el vínculo, la reejecución y la separación de públicos. La migración queda para el operador tras la revisión.
