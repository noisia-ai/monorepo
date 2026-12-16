# Conectores agnósticos de menciones

## Objetivo y límites

Desde una consulta revisada por espacio se elige archivo o API. Fuentes debe explicar la cobertura y el siguiente paso. Ningún acceso remoto durante el desarrollo. No se usan proyectos, feeds ni credenciales del túnel. La migración reservada es 0322. El auditor instala y el fundador autoriza el primer tráfico.

## Progreso

- Leídos los límites del encargo 5, las respuestas de los dos equipos, los contratos 034 y 82, la ingesta y el compositor. Base 5761567e.
- Implementados el contrato, los dos adaptadores, la reserva por cuenta, los recibos, la reanudación, el importador común y el panel del equipo. El transporte externo sigue apagado.
- El ensayo PostgreSQL 17 usa una transacción exterior que revierte el escenario completo. Detectó una diferencia en la importación de archivos anteriores a los conectores. Esos archivos conservan el esquema CSV tipado incluso cuando el lote carece de versión de adquisición.
- Las cuotas de cuenta respetan el menor entre la franquicia gratuita y el saldo configurado. Si se retira la autorización automática con una página en vuelo, se liquida el uso y se descarta el contenido. El ensayo reproduce esa retirada antes de probar pausa y continuación.

## Sorpresas y descubrimientos

La búsqueda sobre el proyecto sólo restringe lo ya recolectado. El [cursor de Listen v2](https://listen.help.sentione.com/reference/paging) exige mantener el cuerpo entre páginas. Ni Listen ni el segundo proveedor tienen conteo acreditado sin descargar. Una observación de marca queda ausente mientras no exista esa capacidad. El histórico por fecha de recolección y las escrituras de proyectos requieren otra concesión.

## Registro de decisiones

Una versión revisada para cada transporte preserva los sellos históricos. Una conexión de servidor vincula cuenta, proyecto o perfil, derechos y revisión. No se deduce cobertura de la mera existencia de una llave. Reutilizar normalización, observaciones, reglas de texto corto y cierre de CSV. Conservar las páginas privadas y sus recibos en PostgreSQL para recuperar la importación sin otra compra.

## Resultado y retrospectiva

Implementación en #547. No activar tráfico con la instalación. Consultar en el PR los resultados por revisión de verify, gallery, postgres-suites y migrated-schema. El ensayo sólo usa respuestas inventadas.

### Instalación y comprobación

1. Integrar tras las comprobaciones. El auditor aplica 0322 antes de desplegar cualquier lector de importaciones. Las tablas nuevas tienen RLS y revocaciones sin políticas de navegador. La bitácora conserva reservas, liquidaciones y ajustes de cuenta. Las tablas de captura sólo aceptan versiones de slot. La tabla de cifras de marca es independiente y queda vacía. No se hace una descarga para llenarla.
2. Desplegar Studio y workers con NOISIA_CONNECTORS_ENABLED y NOISIA_CONNECTOR_TRAFFIC_ENABLED apagadas. La primera habilita la sección de Importaciones para el equipo. La segunda habilita el despacho y los comandos. No habilitarla en esta entrega. La cola usa REDIS_URL y NOISIA_CONNECTOR_QUEUE_NAMESPACE exclusivo por ambiente. El origen de Listen está fijado en el adaptador. SENTIONE_FREE_API_KEY pertenece sólo al worker. No se hereda ningún proyecto predeterminado.
3. Para el ensayo, provisionar la cuenta de Studio en signal_connector_accounts con huella SHA-256 de la credencial, ciclo real, saldos conciliados con otros usos, concurrencia, tarifa por página y tramo en microUSD. La suscripción gratuita tiene hasta 10 000 entregas y 500 solicitudes recientes por mes, 100 cada 15 minutos y máximo dos descargas. Usar saldos menores si corresponde. No hay tope de producción por espacio. CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT sólo en pruebas fuera de producción, opcional, por ejemplo 500. La reserva de una página requiere 50 disponibles.
4. Crear por el flujo de versiones una consulta independiente con proveedor sentione, sintaxis lql-v2 y esquema sentione-listen-v2. El compositor de CSV se conserva. Revisar y promover con periodo civil y zona. Vincular en signal_connector_connections el workspace, organización, marca, versión, fuente, proyecto autorizado, filtros verificados, vigencia, binding y huella de derechos activos. En Global omitir país. La capacidad depende de cobertura comprobada. Con auto_actor y auto_until hay una autorización de cadencia con ese actor y tarifa. Sin ella, el operador con permiso de proceso inicia el tramo desde Fuentes. No se crean espacios ni se genera LQL en el extractor.
5. Tras autorización del fundador, usar un proyecto sintético y verificar consumo, alcance y recibos en la cuenta gratuita. El corte de publicación deja margen de indexación. Si el periodo supera siete días, importar lo anterior por archivo. Para histórico autorizado se separa el modo backfill del incremental por collectedAt. Comparar en cada ciclo los intentos de la cuenta con los recibos, descontar también los envíos sin acuse y registrar en signal_connector_reconciliations sólo la diferencia externa, con evidencia única y responsable. No liberar un envío incierto por timeout. Para detener, apagar el tráfico, dejar cerrar las importaciones ya aceptadas y conciliar las reservas pendientes antes de reanudar.

### Resultado y límites del ensayo sintético

- La fila de corrida contiene el trabajo pendiente con generación y vencimiento. BullMQ recibe sólo identificadores. La cuenta serializa reservas entre réplicas. Una respuesta incierta conserva la reserva, y el corte avanza cuando el lote termina o se acredita una ventana vacía. Los huecos se identifican aparte.
- Las páginas privadas forman un flujo delimitado con cabecera propia y huella del ámbito. Se comprueban antes de insertar y se usan el parser, el léxico, el escritor de bloques y el cierre existente. Las cargas manuales no resuelven esos lotes. La prueba en PostgreSQL 17 usa una cuenta sintética, una pausa y una reanudación, y verifica el objeto sellado. No ejercita el envío externo.
- El adaptador de Instagram acepta sólo un perfil autorizado y un contrato de suscripción inyectado. Falta verificar su ruta, campos de paginación y licencia antes de registrarlo para tráfico. Crear o ampliar un proyecto exige habilitación y derecho Enterprise de la misma llave. Sólo se proporciona el transporte simulado. No hay automatización de sesiones del panel. Falta comprobar el primer intercambio de Listen, la cobertura real del proyecto y las cabeceras de cuota en un ensayo autorizado.
- La comparación de la pantalla usa datos sintéticos en Chromium y WebKit a 390, 1440, 1920 y 2560. Con la tarjeta antigua de siguiente paso hubo CLS 0,024 a 1440. Al combinar con su retirada de #542 las guardias pasaron. La rama no copia el cambio de #542.

### Revisión 5b del 15 de diciembre

- La ventana inicial se valida al crear la corrida y se mantiene para cada página, incluso después de Continuar. En el siguiente incremento gratuito, volver a leer hasta 48 horas para captar publicaciones tardías. El ID del proveedor se cruza en todo el espacio de trabajo entre archivos y API, salvo la revisión explícita dentro de una fuente.
- Los 5xx reciben un recibo de solicitud y hasta tres reintentos con espera creciente. Un envío sin respuesta comprobable consume la reserva máxima al vencer. El despachador libera el cupo y deja el reintento en Fuentes sin asumir consumo cero. El ajuste de saldo por evidencia sigue siendo independiente. Cada ciclo mensual parte del límite UTC configurado de la cuenta.
- Fuentes permite retomar el cursor al pausar por presupuesto o tope de ensayo. Las páginas quedan guardadas y sólo se publica el lote completo. El control de ensayo reserva una página entera por adelantado. Una importación fallida reutiliza las páginas selladas con un lote sucesor, sin otra descarga. Una autorización revocada invalida la reanudación. No se modificó 0322.
