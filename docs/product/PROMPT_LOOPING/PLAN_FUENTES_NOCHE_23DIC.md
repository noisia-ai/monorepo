# Fuentes y recorrido de Studio · 23 de diciembre

## Objetivo

Una marca puede empezar por SentiOne o Monid y seguir importando de ambos. El brief aprobado determina el historial y el muestreo de comentarios. El vocabulario se revisa después del histórico y de cada lote diario, con prueba, límite, historial y reversión. El equipo ve el motivo y conserva la última palabra. El auditor integra y publica. Todo el trabajo se valida con datos sintéticos, PostgreSQL 17 y Redis aislados, transporte simulado y sin publicar agentes.

## Progreso

- [x] Reproducir la cola bloqueada por organizaciones inactivas, las palabras inválidas, la cobertura humana parcial, el linaje y el bloqueo de cuenta del reloj en #871. Revisar la respuesta tardía de Brand OS de #872.
- [x] Verificar la categoría de #864 durante el avance con el candado del plan y la liquidación de #873 frente a publicación y recuperación.
- [ ] Cuando #864 esté integrado, rebasar sólo los dos commits propios de #866 sobre origin/develop. Ejecutar el recorrido en Chromium y WebKit en el commit definitivo, comprobar CI y quitar el borrador.
- [x] Parte 1. Probar ambos órdenes en PostgreSQL y en el recorrido, comprobar que el plan vigente mantiene las conexiones, la ingesta diaria y la deduplicación.
- [x] Parte 2. Verificar las ventanas de uno, tres, doce y veinticuatro meses, la autoridad de los comentarios y los parámetros del transporte. Ejercitar pausa y reanudación en doce meses.
- [x] Parte 3. Revisar el vocabulario con la herramienta de Fuentes y su prueba, excluir ruido y homónimos, aplicar dentro del tope y probar historial, reversión y prioridad de cambios humanos.
- [ ] Validar db, Studio y workers, typecheck y lint, y comprobar todos los controles de GitHub Actions por PR. Registrar la evidencia en PROGRESO.md.

## Sorpresas y descubrimientos

La selección de pendientes aplicaba el límite antes de comprobar el permiso de conectores. Una respuesta falsa sin excepción tampoco rotaba la aprobación. En la prueba sintética las nueve marcas excluidas impedían que se recuperara la décima en el primer ciclo. Las versiones de slot se numeran por espacio y clave, incluso si dos filas comparten la clave. PostgreSQL exige un predecesor inmediato.

## Registro de decisiones

La revisión Fuentes del 23 tiene prioridad. Se filtra primero según la configuración efectiva de la organización, se revalida dentro de la transacción y se actualiza el intento conservando el motivo preciso. El avance sólo necesita la cuenta al establecer una conexión ausente o despachar o resolver una página. La aprobación valida las palabras con la misma conversión por red que el plan. Se distingue una cotización aún pendiente de una propuesta ya iniciada. Al editar se invalida la primera y se conserva el resultado de la segunda. La aplicación requiere un brief aprobado.

## Resultado y retrospectiva

Pasaron 30 casos de conectores, la prueba de bloqueos con tres conexiones de PostgreSQL y 31 casos de interfaz y catálogo en la revisión de #871. La evidencia completa y los enlaces de CI se registran en las secciones de revisión y de entrega de Fuentes del 23 de diciembre.

El motor y la resolución de categoría comparten el candado de taxonomía. La publicación humana sólo toma el plan, así que al liquidar se espera al plan antes de volver a leer su estado. El caso concurrente pasó de `failed/authority` sin página a una importación sellada. Si falla la preparación de la aprobación nueva, se permite finalizar la página enviada antes de esa aprobación, cotejando el intento, la revisión y la corrida original. Se comprobó tanto al recibir la página como al importarla. Se conserva 0403.

### Parte 1 · Dos proveedores

Importaciones sustituía las cuatro conexiones por cero al comparar una huella sintética de Monid con la de Studio. El alta automática ahora calcula el mismo catálogo y crea los mismos espacios de captura que la reconciliación de Studio. Un borrador posterior queda en edición. En sentido inverso, repetir la preparación con un borrador abierto fallaba por una segunda política versión 1. Se reconoce la misma fuente con los mismos derechos y responsable.

Un plan anterior a la categoría requiere actualizar la identidad. Si hay trabajo en curso o un borrador humano, se conserva y se bloquea la sustitución. Al reconciliar se comprueban las consultas copiadas y se trasladan las autorizaciones sin editar el historial. Comprobar sólo que había cuatro conexiones ocultaba un segundo defecto. Las cuatro quedaban sin captura diaria porque el programador desconocía el histórico de sus antecesoras. La consulta de cobertura sigue sólo copias idénticas del mismo origen y permisos. Dos ciclos en PostgreSQL 17 producen exactamente una corrida por red desde el fin del histórico en los tres escenarios. El CSV de SentiOne conserva su licencia propia. La captura de SentiOne por API con conexión aprobada se verifica en el caso dailyHuman de la suite de conectores.

### Parte 2 · Historial y comentarios

El plan ya transformaba los campos del brief en ventanas y muestreo. La vía manual permitía a un analista aprobar la ampliación. El cliente podía encenderla al guardar. Se exigió el permiso en ambas vías y se protegieron los límites. El selector de actividad y la advertencia existente se conservaron. El texto explica la selección y el valor inicial en ambos idiomas.

La petición de YouTube pedía 100 aun cuando quedaban diez. El transporte ahora pide diez y después nueve si recibió una respuesta válida. Las rutas sin parámetro de cantidad siguen limitando al normalizar. La reserva diaria consultaba al adaptador y retiraba los comentarios ante cualquier negativa. Ahora omite comentarios sólo en redes sin esa capacidad. La prueba de un adaptador incompatible falló hasta quitar el segundo intento sin comentarios.

En la base desechable del recorrido pasaron diez casos entre proveedores y brief. Se probaron cliente, analista, Insights Manager, doce ventanas de 30 días, límite bloqueante sin enviar, Continuar, la petición de la publicación más activa y dos respuestas, X, TikTok y un borrador posterior. Pasaron 34 casos del adaptador y 11 de chat y rutas.

### Parte 3 · Ampliación y reversión

Una captura aceptada con `source_reviewed_at` vacío ya indica trabajo pendiente. Se usa esa cola persistente, con bloqueo de fila y consumo en la misma transacción que registra la prueba. El reloj de Fuentes ejecuta los manejadores de vocabulario y prueba que usa el chat. Se mantiene el tope de términos y el límite de gasto del plan. Una tanda diaria necesita su autorización original activa. Se comprueba otra vez antes de reservar. La muestra se descarta si cambió la versión, incluso ante un reintento. El corpus de comparación se limita al espacio de trabajo.

En rojo se generaba una prueba con el interruptor apagado, entraba un homónimo con evidencia contradictoria, una respuesta tardía alteraba una restauración y faltaba la fecha de cambio. En verde pasaron tres escenarios dirigidos de PostgreSQL, 36 casos de Monid y dos pruebas montadas del historial en español e inglés. Se conserva la lectura de versiones anteriores sin inventar fechas. Se editó el perfil de Fuentes para publicación exclusiva del auditor.

### Segunda y tercera revisión · 23 de diciembre

En PostgreSQL 17 se reprodujeron dos interbloqueos 40P01. El motor tenía la taxonomía y esperaba el espacio de trabajo. Ahora la preparación y el avance omiten la taxonomía si la categoría existe, y aplazan su creación si el motor está ocupado. Una consulta automática que ya cubre el manual deja de duplicarse. En Importaciones se bloquean las corridas abiertas y las cuentas implicadas antes del plan de adquisición. Se comprueba otra vez la versión vigente y si hay corridas nuevas antes de copiar. La prueba reserva una corrida diaria sintética mientras otra conexión prepara SentiOne. Pasaron los once escenarios de proveedores y brief.

Una tanda que sólo contenía «Alba», un término incorporado en la segunda versión, no proponía «#nueva». Se usa la versión vigente para reconocer términos relacionados. Al restaurar el brief, «Alba» vuelve a quedar fuera. Pasaron los 32 casos de conectores. El servidor hace las revisiones automáticas y el perfil indica que el chat no debe repetirlas.

La suite PostgreSQL de captura diaria detectó que filtrar por el catálogo de redes de Monid también retiraba los comentarios de SentiOne. Se reprodujeron doce fallos de subpruebas. El catálogo se aplica sólo a Monid. SentiOne conserva los filtros aprobados si su adaptador admite comentarios y puede continuar sólo con publicaciones si carece de esa capacidad. Pasaron las 33 pruebas de ingesta diaria y los once escenarios de brief y proveedores.
