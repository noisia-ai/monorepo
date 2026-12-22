# Correcciones de ingesta diaria

## Progreso
- [x] Rebasar la rama de #847 sobre develop con #839 y probar Monid con transporte sintético.
- [x] Reproducir los siete problemas del auditor con PostgreSQL desechable y el aviso de Fuentes en Chromium y WebKit.
- [ ] Validar la entrega de historial y vocabulario una vez que #844 esté corregido e integrado.
- [ ] Revisar typecheck, lint, las suites de db y Studio y los checks del PR con journey.

## Sorpresas y descubrimientos
La pausa perdía los filtros al emitir la oferta y también perdía el carácter automático al continuar. Una segunda ejecución podía arrancar con una lista de trabajo anterior al apagado. El límite de importación de 48 horas impedía importar una tanda de relleno de siete días.

## Registro de decisiones
El equipo autoriza el trabajo en Ajustes. Cada reanudación guarda quién la ordenó y conserva el titular del permiso diario para el siguiente envío. Fuentes conserva su autorización al encender y apagar el interruptor. Las tandas diarias requieren una autorización vigente y se excluyen bajo el candado de cuenta. La primera retoma el final del historial. Las siguientes vuelven a cubrir las últimas 48 horas o avanzan por semanas desde la última cobertura si hay un hueco mayor. Se respetan las restricciones de historial del proveedor.

## Resultado y retrospectiva
En la rama codex/ingesta-continua, ensayar las migraciones en PostgreSQL 17 desechable y ejecutar las pruebas de signal-mfp-continuous y signal-mfp-connectors, además de `node --test scripts/journey/continuous.test.mjs`. El doble de Monid recorre publicaciones, pausa y comentarios. Comprobar el mismo SHA en todos los checks antes de marcar listo. Sin llamadas pagadas, UAT ni fusiones.
