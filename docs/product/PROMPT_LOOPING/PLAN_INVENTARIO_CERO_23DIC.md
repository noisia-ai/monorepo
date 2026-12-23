# Inventario cero de Studio · 23 de diciembre

## Objetivo y límites

Desde develop, corregir #880, #885 y #886, los accesos al mapa y la galería. Después migrar los controles de marca y administración, procesamiento, y Escucha con las piezas compartidas. La revisión de #880 conserva su migración 0406. Los demás cambios son de interfaz. Mantener el servidor como autoridad de los permisos. Todo ensayo usa datos sintéticos, sin proveedores de pago ni servicios compartidos. El auditor decide la integración.

## Progreso

- Base ece00e09a con la revisión anterior ya publicada. Inventario de 239 controles en 36 archivos y 5 352 reglas antiguas.
- #880 sobre esa base. Un solo lector del catálogo y una sola función para el enlace desde Gestionar y el detalle. En PostgreSQL 17 se comprobaron las descargas de dos estudios al sustituir y retirar uno. El registro inmutable conserva los bytes y la lectura exige vigencia.
- #885 unifica la paleta de Tópicos, resumen mensual, narrativas y barreras. #886 ya exige que cada entrada se use y que el total y los recuentos por archivo no crezcan.
- #889 recupera el mapa con permiso de edición y los enlaces a Estudios. #890 documenta la galería y retira ocho reglas.
- Alta, llamada, selector de perfil y vistas guardadas pasan de 239 a 192. Comprobar los montajes sintéticos en ambos motores y tamaños. Siguiente grupo, procesamiento y evaluación de tópicos.
- Procesamiento y revisión editorial retiran otras 84 excepciones, de 192 a 108. Las capturas de cinco montajes en los dos navegadores detectaron enlaces de 20 px y un estado de consulta tras el error. Se corrigieron y pasaron los diez casos de móvil. Siguiente grupo, Menciones, filtros y navegación de Escucha.
- #891 y #892 publicados. En Escucha, Menciones y navegación se retiran 85 controles. El calendario ocultaba la flecha de avance en pantallas estrechas. Se reutiliza el de UiPeriod con entrada escrita y etiquetas locales. Se probaron las dos direcciones y la escritura en ambos anchos y navegadores. Faltan 23 controles de Resumen, Tópicos y factores de decisión.
- Probar en navegador cada grupo de pantallas a 390 y 1440 en Chromium y WebKit. Guardar capturas y recuentos por pantalla para el auditor en PROGRESO.md.

## Sorpresas y descubrimientos

El recuento de develop ya descuenta los componentes retirados por #852. El destino de configuración de Tópicos exige equipo. El cliente autorizado necesita la edición del mapa visible para clientes.

## Registro de decisiones

Mantener los controles indexados por archivo y expresión hasta su migración. Reducir simultáneamente el recuento del sistema y las excepciones de la guardia. No ocultar diagnósticos con selectores globales.

## Resultado y retrospectiva

Pendiente de las pruebas finales por pantalla, las comprobaciones de cada rama y la verificación sobre develop.
