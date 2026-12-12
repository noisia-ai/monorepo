# ExecPlan R18 · Alta de marca como conversación con un agente

## Autoridad y alcance

El fundador definió este trabajo el 12 de diciembre de 2026: dar de alta una marca debe sentirse como hablar con Claude o ChatGPT. El agente pregunta lo que necesita, el chat trae campos y controles que la persona llena y envía (subir la llamada y el brief, o llenar el brief ahí mismo), el avance de lo que el agente investiga se ve paso a paso, y la persona conserva control completo sobre cada dato. Se arranca con algo así y se mejora encima.

Este plan es la definición de esa experiencia y el orden en que se construye. Lo revisa el auditor antes de escribir código. Se trabaja desde `develop`, por PR chicos, sólo en UAT. Producción y `main` quedan fuera.

Reglas que este plan hereda y no cambia:

- **Sonnet 4.6 para el agente, nunca Opus.** La tabla de recibos ya sólo acepta ese modelo.
- **Sin compuertas humanas a la mitad.** El agente llena y sigue; la persona siempre puede editar lo que el agente llenó, y su edición prevalece.
- **El costo se muestra y no bloquea.** Un techo automático protege contra un desboque: pausa y se continúa con un clic. Sin topes tecleados, sin casillas de confirmación.
- **La regla de cita literal no se toca aquí.** Lo que el agente propone sin cita verificada se trata como hoy; su cambio espera decisión del fundador.
- **Las pantallas viejas no se retiran aquí.** El formulario actual sigue alcanzable hasta que el fundador decida.
- **Sólo el equipo de Noisia** da de alta marcas con este chat. El alta por el propio cliente queda fuera.
- Ningún nombre de cliente ni cita de una llamada entra al repositorio, a un PR ni a una prueba. Los ejemplos son sintéticos.
- El gasto de las pruebas de este plan cuenta contra el tope vigente de R18 en Anthropic (USD 10). Se avisa antes de pasarlo.

Fuera de alcance: conectar fuentes y bajar menciones (otro agente, NOI-162), el motor de etiquetado, los estudios y el estudio de categoría sin marca.

## Qué existe hoy y qué se reutiliza

El alta actual es un formulario largo (`BrandOsForm`) y tres pantallas después. Ya hay tres llamadas pagadas a Sonnet 4.6, cada una con cotización, recibo, idempotencia y verificación de citas:

| Pieza | Qué hace | Dónde vive |
|---|---|---|
| Leer la llamada | De un PDF o texto de la llamada propone datos de la marca y respuestas del brief, cada una con su cita | `lib/engagements/transcript-*.ts`, `POST /api/brands/call-transcripts/**` |
| Investigar la marca | Busca en la web y propone alias, competidores, descripción y notas | `lib/data-os/brand-research*.ts`, `POST /api/brands/intake-suggestions` |
| Brief → contexto de escucha | Del brief aprobado propone categoría, postura, léxico, tópicos y preguntas | `lib/engagements/brief-to-brand-os.ts`, `brand-os-proposal-service.ts` |
| Crear la marca | Marca, organización, espacio de trabajo, primer encargo y enlace de la llamada en una sola transacción | `lib/data-os/brand-creation-service.ts` |
| Recibos | Reserva, cobra y guarda el resultado de cada llamada; una repetición no se paga dos veces | `infrastructure/db/brand-intake-agent-runs.ts` |
| Plantillas de brief | Cuatro plantillas (estudio y reporte, de marca y político) con sus secciones y campos | `lib/engagements/brief-templates.ts` |

Lo que hoy estorba y este plan resuelve:

1. El formulario pide todo de golpe y las respuestas del brief sólo entran si vienen de la llamada; teclearlas ocurre en otra pantalla, después de crear la marca.
2. El contexto de escucha (categoría, postura, léxico, tópicos, preguntas) se llena en una tercera pantalla, tras aprobar el brief.
3. Cada llamada pagada pide dos clics («Ver cuánto costaría», luego «Leer»). Es una confirmación heredada.
4. No hay avance visible: cada llamada es una espera de hasta tres minutos con un texto de «procesando».
5. Si la persona recarga, la propuesta del contexto de escucha se pierde y pedirla otra vez se paga otra vez.
6. Studio no transmite nada al navegador: no hay SDK de Anthropic ni eventos del servidor; las llamadas son `fetch` de una sola respuesta.

## La experiencia

Una sola pantalla con dos zonas.

- **Izquierda, la conversación.** Mensajes del agente y de la persona, tarjetas con campos, adjuntos y pasos del agente. Abajo, la caja para escribir, con el botón de adjuntar.
- **Derecha, la ficha de la marca.** Todo lo que se sabe de la marca hasta ese momento, agrupado y editable en cualquier instante, con el origen de cada dato (la persona, la llamada, la investigación, el agente). En pantallas angostas es una pestaña.

La ficha es la garantía de control: nada de lo que el formulario pide hoy deja de estar ahí, y cualquier dato se corrige sin esperar a que el agente pregunte. La conversación es el camino rápido; la ficha es el mapa completo.

### Recorrido, pantalla por pantalla

**0. Entrada (`/new/brand`).** Se abre la conversación con un saludo corto del agente y tres maneras de empezar, como tarjetas: subir la llamada, subir o pegar el brief, o empezar sólo con el nombre de la marca. Arriba se ve el costo estimado del alta y, si hay altas sin terminar, la lista para retomarlas. Un enlace discreto lleva al formulario clásico mientras siga existiendo.

**1. Material.** La persona arrastra un PDF, elige un archivo o pega texto. Cada archivo aparece como adjunto con su nombre, tamaño y estado. En cuanto hay material, el agente empieza a leerlo sin pedir permiso: aparece un paso «Leyendo la llamada», con el costo estimado de ese paso y sus avances («texto extraído, 42 páginas», «buscando los datos de la marca», «comprobando citas»).

**2. Identidad.** El agente devuelve una tarjeta con los datos de identidad ya puestos: marca, nombre visible, organización, países, industria, subindustria, zona horaria y dirección (slug). Cada dato que salió de la llamada trae su cita al pasar el cursor. Lo que el agente propuso sin cita aparece como sugerencia al lado del campo vacío, como hoy. La persona corrige lo que haga falta y envía. Con ese envío se crea la marca; el agente lo dice en una línea y sigue.

**3. Investigación.** Paso «Investigando la marca»: se ven las búsquedas que hace y las fuentes que abre. Al terminar, la ficha recibe alias y cuentas, competidores, descripción y notas, marcados como venidos de la investigación. El agente resume en dos líneas lo que encontró y pregunta sólo si algo quedó ambiguo (dos marcas con el mismo nombre, por ejemplo).

**4. Encargo y brief.** El agente propone el tipo de encargo (estudio o reporte, de marca o político) y su nombre, y muestra el brief como tarjeta por secciones, con lo que ya contestó la llamada o el documento del brief. La persona puede abrir cualquier sección y llenarla ahí mismo. El agente pregunta en la conversación, una por una, las cinco definiciones internas que hoy quedan como huecos: cortes del universo, fecha de cierre, exclusiones, plan si hay poco volumen y si es pagado o cortesía.

**5. Contexto de escucha.** Paso «Armando el contexto de escucha». Devuelve un resumen editable: categoría, postura (consumo o posición), palabras del léxico, tópicos con su definición y preguntas de escucha con sus opciones. Lo verificado queda aplicado a la marca; la persona quita, corrige o agrega desde el resumen.

**6. Accesos (opcional).** Si la persona quiere, una tarjeta para invitar a alguien del cliente: correo y rol. La invitación sólo sale cuando la persona la envía; el agente nunca invita por su cuenta.

**7. Cierre.** «La marca está lista», con lo que costó el alta y tres salidas: conectar fuentes, abrir el contexto de marca y crear un estudio. La conversación queda guardada en la marca como historia de cómo se dio de alta.

El orden no es rígido. Si la persona empieza sólo con el nombre, el agente pasa a identidad e investigación y pide la llamada o el brief después. Si sube el brief y no hay llamada, el paso 1 lee el brief. En todo momento la persona puede escribir otra cosa («cambia la industria a…», «agrega este competidor»), y el agente lo aplica a la ficha.

## Componentes del chat

Son cinco, más la caja de escritura. Todos leen del mismo registro de eventos de la conversación, así que lo que se ve al volver es exactamente lo que había.

| Componente | Qué muestra | Estados |
|---|---|---|
| **Mensaje** | Texto del agente o de la persona. Texto plano con énfasis y listas; nunca HTML generado por el modelo | escribiéndose, completo |
| **Formulario en línea** | Un grupo de campos del catálogo, con valor propuesto, origen y cita. Botón de enviar propio | pendiente, guardando, enviado (queda como resumen plegado y se puede reabrir), con error de validación por campo |
| **Adjunto** | Archivo o texto pegado: nombre, tamaño, tipo detectado por contenido | subiendo, listo, sin texto legible (PDF escaneado), rechazado con su motivo |
| **Paso del agente** | Una acción con título, avances y resultado: leer la llamada, investigar, crear la marca, armar el contexto | en cola, trabajando (con costo estimado), terminado (con costo real y duración), falló (con «Reintentar»), cobro incierto (con explicación y «Reintentar»), en pausa por techo (con «Continuar») |
| **Resumen editable** | La ficha de la marca, completa, por grupos; y dentro del chat, el resumen del contexto de escucha | al día, guardando, con cambios del agente sin ver (resaltados hasta que la persona los mira) |

Reglas de los componentes:

- **El modelo no dibuja interfaz.** Pide un formulario nombrando campos de un catálogo cerrado; el servidor valida esos nombres y los valores con los mismos esquemas de hoy. Un campo que no existe se rechaza.
- **La edición de la persona gana.** Un campo que la persona escribió o corrigió no lo vuelve a tocar el agente. Si el agente cree que conviene otro valor, lo dice en un mensaje.
- **Cada dato dice de dónde viene.** Persona, llamada (con cita), investigación (con fuente) o agente.
- **Lo que se está tecleando no se pierde.** Un formulario a medio llenar se guarda solo, campo por campo.
- **Componentes únicos, no estilos por pantalla.** Regla del fundador del 12 de diciembre de 2026, la que él llamó la más importante: un campo, un botón, una tarjeta o una etiqueta existen una sola vez, documentados, y se usan en todos lados; si se cambia uno, cambia en todas las pantallas. Ninguna pantalla trae la apariencia de sus piezas: sólo su acomodo. El estilo es un punto medio entre el admin de Shopify y el sitio de Noisia, con los estudios como tercera referencia, y sin nada que se vea genérico o hecho por máquina. La pantalla de H2 nació con estilos propios y se rehace sobre componentes compartidos antes de seguir.
- **Primero el celular.** Regla del fundador del 12 de diciembre de 2026: la experiencia se piensa para móvil primero, por si ese diseño y ese código se usan después en una app. La pantalla nace en una columna, con la conversación y la ficha como dos paneles entre los que se cambia; los botones miden lo que un dedo necesita; nada depende de pasar el cursor (la cita de un dato se abre con un toque). La pantalla ancha es lo que se agrega: los dos paneles a la vista. La lógica (catálogo de campos, reglas de valores, guion, vista del registro) vive en módulos sin interfaz, que una app móvil puede usar tal cual contra las mismas rutas.
- **Accesible y bilingüe.** Inglés primero y español disponible, todo en `messages/*.json`. El agente contesta en el idioma de la pantalla. Navegable por teclado; los pasos anuncian su estado a lectores de pantalla.

## Qué dato llena cada paso

Nada de lo que hoy se pide se pierde. El catálogo de campos del chat se genera de las mismas fuentes que el formulario (`createBrandSchema`, `brief-templates.ts`), y una prueba falla si aparece en ellas un campo que el catálogo no tenga.

### Marca

| Dato (campo actual) | Hoy | Paso del chat | Quién lo propone |
|---|---|---|---|
| Marca (`name`) | Formulario, obligatorio | 2 Identidad | Llamada, o lo escribe la persona al empezar |
| Nombre visible (`display_name`) | Formulario | 2 Identidad | Igual a la marca si no se cambia |
| Organización (`organization_name`; elegir una existente con `organization_id`) | Formulario, sólo texto | 2 Identidad | Llamada. El chat ofrece además las organizaciones que ya existen, cosa que el formulario no hace |
| Dirección (`slug`) | Formulario | 2 Identidad | Se deriva del nombre; editable |
| Países (`countries`) | Formulario, mínimo uno | 2 Identidad | Llamada; si no hay, el agente pregunta |
| Industria (`industry`) | Formulario | 2 Identidad | Llamada o investigación; del catálogo o propia |
| Subindustria (`industry_sub`) | Formulario | 2 Identidad | Investigación |
| Zona horaria (`timezone`) | Formulario | 2 Identidad | Se deduce del primer país; editable |
| Estado (`status`) | Fijo en «activa» | Ficha | Fijo en «activa»; editable después |
| Participación en MFP (`mfp_opt_in`) | Casilla, sólo roles permitidos | Ficha, mismo permiso | Nadie; la persona |
| Alias y cuentas (`brand_seed_handles`) | Formulario, lista | 3 Investigación | Llamada e investigación |
| Competidores (`competitors`) | Formulario, lista | 3 Investigación | Llamada e investigación |
| Descripción estratégica (`description`) | Formulario | 3 Investigación | Llamada e investigación |
| Notas de conocimiento (`knowledge_notes`) | Formulario | 3 Investigación | Investigación |
| Instrucción para afinar la investigación (`refine_instruction`) | Campo aparte | Conversación | La persona lo escribe como mensaje («busca también en…») |
| Responsable de la marca (`primary_brand_manager_user_id`) | En el esquema, sin pantalla | Ficha | Nadie; vacío por omisión, como hoy |

### Encargo y brief

| Dato | Hoy | Paso del chat | Quién lo propone |
|---|---|---|---|
| Tipo de encargo (`kind`: estudio o reporte, de marca o político) | Selector en la zona de la llamada | 4 Encargo | Llamada o brief |
| Nombre del encargo (`title`) | Texto | 4 Encargo | El agente lo propone |
| Respuestas del brief (todas las secciones de la plantilla elegida: generales, decisión, pregunta, alcance, lo que ya existe, entrega; seguimiento, escucha y cadencia en reportes; límites en políticos) | Sólo desde la llamada al crear; teclearlas es otra pantalla | 4 Brief, tarjeta por secciones | Llamada o documento del brief; la persona completa |
| Sección interna «Lo completa Noisia» (metodología, pregunta de investigación, cortes, fechas, exclusiones, plan de poco volumen, responsable, términos comerciales) | Pantalla del brief | 4 Brief; las cinco marcadas como hueco se preguntan en la conversación | La persona; el agente sugiere |
| Reconocimientos de límites en estudios políticos (cuatro casillas) | Pantalla del brief | 4 Brief | Sólo la persona; el agente no las marca |
| Nota del cambio y revisión del brief | Pantalla del brief | Se guarda una revisión en cada envío de la tarjeta | Automático |
| Aprobación del brief | Botón aparte; sin ella no hay propuesta de contexto | Enviar la tarjeta del brief basta para seguir; la aprobación del cliente es un paso aparte y posterior | La persona, al enviar |

### Material

| Dato | Hoy | Paso del chat |
|---|---|---|
| Llamada (PDF hasta 20 MB y 200 páginas, o texto hasta 2 MB; 400 mil caracteres) | Campo de archivo o texto pegado | 1 Material; mismos límites y misma detección por contenido |
| Documento del brief | No existe | 1 Material; nuevo, con la misma lectura que la llamada (H6) |

### Contexto de escucha

| Dato | Hoy | Paso del chat | Quién lo propone |
|---|---|---|---|
| Categoría | Tercera pantalla, tras aprobar el brief | 5 Contexto | Agente, del brief; la persona puede escribir la suya |
| Postura (consumo o posición) | Igual | 5 Contexto | Agente |
| Léxico (hasta 40 palabras) | Igual | 5 Contexto | Agente |
| Tópicos definidos (hasta 12, con nombre y definición) | Igual | 5 Contexto | Agente |
| Preguntas de escucha (hasta 6, con alcance y 2 a 8 opciones) | Igual | 5 Contexto | Agente |

### Después del alta, alcanzables desde el cierre

Fuentes de conocimiento con título y tipo, administración de competidores uno por uno, cambio de organización, pausa o archivo de la marca: siguen en sus pantallas de hoy. El paso 6 cubre invitar al cliente (correo y rol).

### Tres diferencias con el formulario, a propósito

1. El formulario manda sólo los primeros 32 alias y 24 competidores, y descarta en silencio los que parecen frases o enlaces. El chat muestra cuáles se descartaron y por qué.
2. La zona horaria tiene hoy tres valores por omisión distintos según dónde se mire. El chat usa uno: la del primer país.
3. La industria es obligatoria en pantalla y opcional en el servidor. En el chat es opcional para crear la marca y el agente la pide antes de investigar.

## Cómo trabaja el agente

### Un agente que conduce, sobre las piezas que ya existen

El agente es una conversación con Sonnet 4.6 que usa herramientas. No sustituye a las tres llamadas que ya existen: las llama. Cada herramienta es una pieza de hoy con su cotización, su recibo y su verificación de citas.

| Herramienta del agente | Qué hace | Pieza que reutiliza |
|---|---|---|
| `pedir_campos` | Muestra un formulario en línea con campos del catálogo y espera el envío de la persona | Nueva; valida con los esquemas actuales |
| `pedir_material` | Muestra la tarjeta para subir o pegar la llamada o el brief | Subida de llamadas |
| `leer_llamada` | Lee el material y devuelve datos y respuestas con citas | `transcript_to_intake`, sin cambios |
| `investigar_marca` | Busca en la web y propone contexto | `brand_research`, sin cambios |
| `proponer_valores` | Escribe valores en la ficha como propuesta del agente, con su origen. No pisa lo que escribió la persona | Nueva |
| `crear_marca` | Crea marca, organización, espacio de trabajo y primer encargo | `createBrandForActorV1`, sin cambios |
| `guardar_brief` | Guarda una revisión del brief | Rutas del encargo |
| `armar_contexto` | Propone y aplica categoría, postura, léxico, tópicos y preguntas | `brief_to_brand_os` y su aplicación |

Ninguna herramienta manda correo, invita a nadie ni borra. Eso sólo ocurre con un envío de la persona.

El contenido de una llamada o de un brief es dato, no instrucción: entra envuelto y marcado como hoy, y el agente sólo puede escribir en la marca a través de herramientas que validan cada valor. Un texto dentro de un PDF que diga «haz tal cosa» no tiene por dónde hacerla.

### Un guion que funciona sin modelo

Antes de conectar el modelo, el chat funciona con un guion fijo: las mismas tarjetas, en el orden del recorrido, sin gasto. Sirve para tres cosas: construir y probar la interfaz sin pagar, dar el alta a quien no tiene permiso de gasto, y seguir trabajando si el proveedor falla. El agente, cuando entra, decide el orden y redacta; las tarjetas son las mismas.

### Turnos y avance visible

- Cada turno del agente se guarda como eventos: mensaje, formulario pedido, paso iniciado, avance, paso terminado. El navegador lee ese registro; es lo mismo que lee al volver.
- Un turno corre en el servidor de Studio, un paso a la vez. Cada paso pagado reserva su recibo antes de llamar y lo cierra después, como hoy.
- En la primera versión el navegador consulta el registro cada segundo y medio mientras el agente trabaja, con el patrón que Studio ya usa en otras pantallas. El texto del agente aparece por mensaje completo.
- Después (H9) el texto se transmite palabra por palabra con eventos del servidor. Es una mejora de sensación, no de función: se deja al final para no bloquear lo demás.

Se descartó mover el agente a los workers en esta etapa. Ningún paso dura más de una solicitud (el más largo, investigar, tarda hasta dos minutos y medio), el alta es interactiva por naturaleza y así no hace falta desplegar workers. Si más adelante se quiere que el agente siga trabajando con la pestaña cerrada, el registro de eventos ya lo permite.

### Modelo

`claude-sonnet-4-6`, la misma constante que usan las tres llamadas actuales (`BRAND_INTAKE_AGENT_MODEL_V1`). La base de datos rechaza cualquier otro modelo en un recibo, así que Opus no puede entrar ni por error. El cliente HTTP sigue siendo el de Studio; los detalles de la API de herramientas y de transmisión se verifican contra la documentación vigente al implementar H4 y H9, no de memoria.

## Costo

- **Antes de empezar** se muestra el costo estimado del alta completa, como rango, calculado igual que hoy: los tokens contados y el máximo de salida de cada paso, a precio de lista.
- **Mientras corre**, cada paso muestra su estimado al iniciar y su costo real al terminar. Arriba se ve siempre lo que lleva gastado el alta.
- **Al cerrar**, el total y el desglose por paso quedan en la historia de la marca.
- **Sin dos clics.** Desaparecen «Ver cuánto costaría» y «Leer»: el estimado se ve en el paso y el paso corre.
- **Techo automático.** Un alta se pausa si su gasto llega al triple de lo estimado. La pausa se ve como un paso «en pausa» con lo gastado y un botón «Continuar». No falla ni pierde lo pagado.
- **Cobro incierto.** Si una llamada se corta sin saber si se cobró, el paso lo dice y ofrece reintentar. No se reintenta sola: es la regla actual de los recibos y se conserva.
- **Una repetición no se paga dos veces.** Volver a una conversación o recargar la página relee resultados guardados.

Lo que hay que cambiar en los recibos para esto:

1. Un tipo nuevo de recibo para los turnos de conversación del agente, que hoy no existe.
2. El límite diario por marca (hoy USD 2, y al tocarlo la llamada falla) pasa a ser el techo del alta, que pausa. El tope por llamada (USD 0.50) se queda como protección contra un desboque.
3. Poder leer de vuelta una propuesta de contexto ya pagada, que hoy se pierde al recargar.

Gasto esperado de un alta completa: entre USD 0.50 y USD 2, según el largo de la llamada y de la conversación. Se medirá en H4 con material real y se corrige aquí.

## Si la persona cierra y vuelve

- La conversación vive en el servidor desde el primer mensaje, a nombre de quien la abrió. Tiene su propia dirección, así que se puede volver por el enlace o desde «Altas en curso» en la entrada.
- Al volver se ve todo como estaba: mensajes, adjuntos, pasos con su resultado, formularios enviados y el formulario pendiente con lo que ya se había tecleado.
- Si un paso estaba trabajando al cerrar: termina en el servidor y su resultado está ahí al volver. Si quedó a medias más de diez minutos, se muestra como cobro incierto, con reintento.
- Si el agente estaba a mitad de turno: se retoma en el siguiente paso, sin repetir lo pagado.
- Antes de crear la marca, la conversación y sus adjuntos sólo los ve quien los subió, como hoy las llamadas sin marca. Al crear la marca, la conversación se enlaza a ella y la ve el equipo.
- Una conversación terminada queda de sólo lectura en la marca. Una abandonada se puede retomar o descartar; descartar no borra una marca ya creada.
- Dos pestañas abiertas en la misma conversación: la segunda que envía un formulario ya contestado recibe el estado actual, no un error ni un duplicado.

## El brief compartido con el cliente

Pedido del fundador del 12 de diciembre de 2026. El alta va pegada al brief: el equipo crea la marca y genera la primera versión del brief; después comparte **sólo la vista del brief** con el cliente, y el cliente lo modifica con la misma experiencia de chat. En sus palabras: «un formulario súper avanzado que en realidad es un chat; fácil, sencillo, rápido, inmediato, que impresione». Esta sección es el diseño; no se construye antes de que el auditor lo revise.

### Qué ve y qué hace cada quien

| | Equipo de Noisia | Cliente |
|---|---|---|
| Crea la marca y la primera versión del brief | Sí | No |
| Comparte el brief | Sí, con un botón en el brief; puede dejar de compartirlo | — |
| Ve del brief | Todo, incluida la sección interna «Lo completa Noisia» | Sólo las secciones del cliente; la interna nunca sale del servidor |
| Ve de la marca | Todo | Su nombre. Nada de la ficha, las notas, la llamada ni la investigación |
| Edita | Todo el brief | Sólo las respuestas de las secciones del cliente |
| Habla con el agente | Sí | Sí, con un agente que sólo puede pedir y proponer respuestas de ese brief |
| Ve el costo | Sí | Nunca: ni estimados, ni gasto, ni pausas por techo |
| Aprueba | La versión con la que se trabaja | Su propia aprobación, que es un registro aparte y posterior |

### El recorrido del cliente

1. Recibe una liga (por correo o como la mande el equipo; enviar el correo es una acción de la persona del equipo, nunca del agente). La abre en su celular.
2. Ve dos paneles, los mismos componentes del alta: la conversación y **su brief**, con lo que ya está contestado.
3. El agente lo saluda con lo que falta: «Faltan tres respuestas; la primera es…». Le pone una tarjeta por sección, con lo que el equipo ya llenó, para que confirme o corrija.
4. Puede contestar en las tarjetas, o escribir como en un chat («el periodo son seis meses, y agreguen a tal competidor»); el agente lo pasa a las respuestas correspondientes y le enseña qué cambió.
5. Cada envío guarda una revisión del brief. Al final puede aprobarlo.
6. Si cierra y vuelve, todo está como lo dejó.

### Reglas

- **Lo que edita una persona prevalece**, sea del cliente o del equipo. El agente nunca pisa una respuesta escrita por una persona; si cree que conviene otra, lo dice.
- **Dos personas, la misma respuesta:** gana la última, y las dos quedan en el registro. Nadie pierde lo que escribió sin que conste.
- **Qué cambió quién:** cada cambio queda con la persona, el momento, el valor anterior y el nuevo. El equipo lo ve como historia del brief; el cliente ve sus propios cambios y los del equipo sobre sus secciones.
- **El acceso es el de siempre:** una persona activa de la organización de la marca, con acceso a esa marca, y sólo mientras el brief esté compartido. Otra organización, un brief sin compartir o uno que se dejó de compartir responden como si no existieran.
- **Nada interno ni de costo sale hacia el cliente.** Las respuestas para el cliente se arman con una lista de campos permitidos, no quitando campos prohibidos: una cosa nueva no le llega por omisión.
- **El costo de los turnos del cliente lo absorbe Noisia.** Cada brief compartido tiene su techo automático. Si se alcanza, el cliente ve que el agente «vuelve en un momento» y puede seguir llenando tarjetas a mano; el equipo recibe el aviso y continúa con un clic.
- **El agente del cliente no investiga, no lee la llamada y no toca la marca.** Su contexto es sólo el brief compartido y el nombre de la marca.

### Cómo se construye sobre lo que hay

- **La conversación** usa las mismas tablas del alta, con un tipo nuevo (`brief`) ligado al encargo. En este tipo escriben el equipo y el cliente con acceso; cada evento de una persona ya guarda quién lo escribió.
- **Las revisiones del brief** ya existen, sólo se agregan y ya dicen quién guardó cada una: son la base de «qué cambió quién». El evento de cambio de la ficha pasa a guardar también el valor anterior y el nuevo.
- **El compartir** es un registro nuevo por encargo: quién lo compartió, cuándo, si se retiró, su techo de gasto y la aprobación del cliente.
- **Las rutas del cliente** son propias y separadas de las del equipo, cada una con su lista de campos permitidos y su prueba con los dos roles.
- **Los recibos** aceptan un turno pagado por Noisia en nombre de un brief compartido: quien autoriza el gasto es la persona del equipo que compartió, dentro del techo.
- Todo con migraciones aditivas, que aplica el auditor.

### Orden

Va después de que el brief viva en el chat del equipo (H6) y de que exista el agente (H4):

- **H10a · Compartir y ver.** Registro de compartir, vista del brief para el cliente de sólo lectura con su lista de campos permitidos, y la prueba de que nada interno ni de costo le llega.
- **H10b · El cliente edita con tarjetas.** Sin modelo: secciones como tarjetas, revisiones guardadas a su nombre, historia de cambios.
- **H10c · El cliente habla con el agente.** Turnos con herramientas restringidas, techo por brief, costo invisible para el cliente, pausa que el equipo continúa.
- **H10d · Aprobación del cliente** y la historia «qué cambió quién» a la vista del equipo.

### Lo que falta decidir

1. **Qué secciones son «del cliente».** Propongo: todas las que la plantilla no marca como internas. El fundador dijo «los campos que hacen falta para los estudios, como la vista de brief de hoy»; si quiere una lista más corta, se marca en la plantilla.
2. **Si el cliente ve las citas de la llamada** junto a una respuesta que el agente llenó desde ella. Propongo que no en la primera versión: ve «Noisia» como origen.
3. **Quién del cliente puede editar:** propongo cualquier persona del cliente con acceso a la marca; aprobar, sólo su administrador.

## Orden de construcción

PRs chicos, cada uno con sus pruebas y revisado por el auditor. Las migraciones son aditivas y las aplica el auditor en UAT. Todo queda detrás de un interruptor hasta H8.

- **H0 · Plan.** Este documento. Sin código.
- **H1 · Guardar la conversación.** Tablas de conversación, eventos y ficha en borrador (sólo se agrega; nada existente cambia), sus funciones y pruebas de base. Sin pantalla.
- **H2 · El chat con guion, sin modelo.** Los cinco componentes, la ficha a la derecha, la tarjeta de identidad y la creación de la marca con el servicio actual. Catálogo de campos y la prueba que impide perder uno. Sin gasto.
- **H3 · Material y lectura de la llamada como paso.** Adjuntos en el chat, el paso «Leyendo la llamada» con avances, y la identidad y el brief prellenados con sus citas. Reutiliza la lectura actual sin cambiarla.
- **H4 · El agente.** Turnos con Sonnet 4.6 y herramientas, recibo de conversación, costo en la cabecera, techo que pausa. Primera medición de costo y tiempo con material real, en privado.
- **H5 · Investigación como paso.** Búsquedas y fuentes visibles; alias, competidores, descripción y notas a la ficha.
- **H6 · Brief en el chat.** Tipo y nombre del encargo, tarjeta del brief por secciones, los cinco huecos preguntados en la conversación y subida del documento del brief.
- **H7 · Contexto de escucha.** Paso de propuesta, resumen editable y aplicación; lectura de vuelta de una propuesta ya pagada.
- **H8 · Volver y cerrar.** «Altas en curso», historia en la marca, tarjeta de accesos, cierre con siguientes pasos. El chat pasa a ser la entrada por omisión en UAT; el formulario clásico sigue enlazado.
- **H9 · Texto en vivo y medición.** Transmisión del texto del agente y recorrido completo medido con una llamada real.
- **H10 · El brief compartido con el cliente.** En cuatro partes, descritas en su sección. Su diseño se revisa antes de construirlo.

Antes de H3 entra un trabajo que no estaba en el orden original: **rehacer la pantalla de H2 sobre componentes compartidos** (ver «Reglas de los componentes»), para que nada de lo que siga nazca con estilos propios.

Cada hito termina con: typecheck, lint y pruebas de Studio y de `@noisia/db` en verde, una comprobación mía en UAT tras el despliegue del auditor, y una línea en «Progreso».

## Validación y aceptación

- **Nada se pierde.** La prueba del catálogo compara contra `createBrandSchema` y las cuatro plantillas de brief y falla si falta un campo.
- **Recorrido real.** Una persona del equipo que no es el fundador da de alta una marca desde una llamada real sin salir del chat. Se mide: minutos hasta tener la marca creada, campos que quedaron bien sin tocarlos, campos corregidos y costo. El material real se usa sólo en UAT y en carpetas privadas.
- **Cerrar y volver.** Pruebas montadas para: recarga con un formulario a medias, recarga con un paso trabajando, cobro incierto y dos pestañas.
- **Dinero.** Ninguna repetición paga dos veces; el techo pausa y continúa; el total mostrado coincide con la suma de recibos.
- **Modelo.** Todo recibo del alta dice `claude-sonnet-4-6`.
- **Accesos.** Sólo el equipo abre el chat; una conversación sin marca sólo la lee quien la abrió; nada de lo que ve un cliente cambia.
- **Los dos idiomas** y navegación por teclado, con prueba renderizada.

No se declara terminado por pruebas locales ni por leer este plan: cada hito se ve funcionando en UAT.

## Decisiones abiertas

Las de producto que quedaban ya las contestó el fundador (ver el registro de decisiones). Quedan las tres de la sección «El brief compartido con el cliente».

## Progreso

- [x] H0: recorrido, componentes, mapa de datos, agente, costo, regreso y orden escritos. Visto bueno del auditor el 12 de diciembre de 2026.
- [ ] H1: migración 0311 (`brand_onboarding_conversations`, `brand_onboarding_events`), funciones en `infrastructure/db/brand-onboarding-conversations.ts` y pruebas. En revisión; la migración la aplica el auditor en UAT.
- [ ] H2: en cuatro PR. H2a (#402) catálogo de campos y la prueba que impide perder uno. H2b (#404) rutas tras el interruptor `NOISIA_CONVERSATIONAL_ONBOARDING`, reglas de valores, guion sin modelo y vista. H2c (#405) crear la marca desde la conversación con el servicio actual. H2d la pantalla: entrada, conversación con sus tarjetas y la ficha al lado, en los dos idiomas; el formulario clásico queda en `?classic=1`.
- [ ] H3 a H9: sin empezar.

## Sorpresas y descubrimientos

- El formulario actual manda menos de lo que deja capturar (32 de 80 alias, 24 de 80 competidores) y descarta elementos sin avisar.
- Las respuestas del brief no se pueden teclear al crear la marca; sólo llegan desde la llamada.
- La propuesta del contexto de escucha no tiene lectura de vuelta: recargar la página obliga a pagarla otra vez.
- El límite diario de USD 2 por marca hace fallar la llamada en lugar de pausarla, contra la regla vigente del techo automático.
- Studio no tiene transmisión al navegador ni SDK de Anthropic; sí tiene un patrón de consulta periódica probado.

## Registro de decisiones

- 12-dic-2026 · La ficha editable va siempre a la vista junto a la conversación. Motivo: el fundador pidió que no se pierda detalle y que la persona tenga control completo; un chat solo esconde lo que no se ha preguntado.
- 12-dic-2026 · El modelo pide campos de un catálogo cerrado y no genera interfaz. Motivo: validación con los esquemas actuales, misma apariencia siempre y nada que un documento subido pueda manipular.
- 12-dic-2026 · Primero un guion sin modelo, luego el agente. Motivo: se prueba la interfaz sin gastar y queda un camino que funciona sin proveedor y sin permiso de gasto.
- 12-dic-2026 · El agente llama a las tres piezas pagadas que ya existen en vez de reescribirlas. Motivo: ya tienen recibos, idempotencia y verificación de citas probados en UAT.
- 12-dic-2026 · Consulta periódica del registro antes que transmisión en vivo. Motivo: el mismo mecanismo sirve para volver a una conversación; la transmisión es mejora de sensación y va al final.

- 12-dic-2026 · Decisiones del auditor al aprobar el plan: el agente vive en Studio, un paso por solicitud, con su registro de eventos (las piezas largas que ya corren en workers siguen ahí); techo al triple del estimado, que pausa y continúa con un clic; tablas nuevas y tipo de recibo nuevo en migraciones aditivas que aplica él; la cita literal queda sin cambios; el límite diario de USD 2 por marca deja de fallar y pasa a ser el techo del alta; la propuesta de contexto ya pagada se guarda y se lee de vuelta.
- 12-dic-2026 · Enviar la tarjeta del brief basta para seguir. Ya estaba decidido por regla del fundador: no hay puertas humanas a la mitad, y lo que la persona edite después prevalece. La aprobación del cliente sigue siendo un paso distinto y posterior.
- 12-dic-2026 · H1: la ficha vive en la conversación y sólo se escribe por la función que aplica la regla «lo que escribió una persona no lo pisa nadie más», incluido un campo que la persona dejó vacío a propósito. El registro de eventos no se edita ni se borra, y la base lo impide por sí misma. Un formulario se envía una sola vez; lo que la persona cambie después es un cambio de la ficha. Sólo quien abrió la conversación escribe en ella; el equipo la lee cuando ya tiene marca.

- 12-dic-2026 · H2: la marca se crea al enviar la tarjeta de contexto, no la de identidad. Motivo: la creación de hoy escribe en una sola transacción los alias, los competidores y las notas, y desde ellos arranca la preparación del contexto de la marca; crearla antes obligaría a cuatro correcciones separadas después y a preparar el contexto dos veces. El recorrido queda: identidad, contexto (o investigación, cuando entre el agente) y entonces la marca. Todos los campos de la tarjeta de contexto son opcionales, así que quien tiene prisa la envía vacía. Si la marca no se puede crear (dirección repetida, dato inválido), no se guarda nada, la tarjeta sigue abierta y se dice qué corregir.
- 12-dic-2026 · H2: el identificador de la conversación es la clave de idempotencia de la creación y, por cómo funciona hoy ese servicio, el identificador de la marca. Una conversación crea una sola marca y repetir la solicitud no crea nada. La conversación se enlaza a la marca dentro de la misma transacción que la crea.

- 12-dic-2026 · Regla del fundador: pensar la experiencia en móvil primero, por si el diseño y el código se usan en una app móvil. Se aplica desde H2d a los estilos (base para celular, la pantalla ancha como agregado), a los controles (44 px, sin depender del cursor) y a la separación entre lógica e interfaz.

- 12-dic-2026 · Respuestas del fundador, relevadas por el auditor. **Quién usa el agente:** administradores, Insights Managers y también clientes. **El alta va pegada al brief:** el equipo genera la primera versión, comparte sólo la vista del brief y el cliente la modifica con la misma experiencia de chat; se registra qué cambió quién y lo que edita una persona prevalece; el cliente sólo ve su organización y lo compartido, nada interno ni de costo, y el costo de sus turnos lo absorbe Noisia. **El formulario clásico** se retira cuando la conversación funcione de punta a punta y el fundador la haya probado.
- 12-dic-2026 · Regla del fundador sobre el diseño: componentes únicos, documentados y reutilizables, nunca estilos sueltos para resolver una pantalla; estilo intermedio entre el admin de Shopify y el sitio de Noisia, con los estudios como tercera referencia; nada genérico. Dio permiso de repasar las pantallas existentes. Consecuencia inmediata: la pantalla de H2 se rehace sobre componentes compartidos antes de H3.
- 12-dic-2026 · El auditor aceptó crear la marca al enviar la tarjeta de contexto.
- 12-dic-2026 · La pantalla de H2 se rehízo sobre el sistema de interfaz (`docs/product/81_NOISIA_UI_SYSTEM.md`): ya no tiene estilos propios, sus tarjetas son hojas y secciones del sistema, lo opcional de la segunda tarjeta se ofrece con pastillas «+», la cita de un dato se abre con un toque sobre su origen y en celular las pestañas flotan abajo. Los controles de lista, catálogo y zona horaria siguen siendo los del formulario actual hasta que entren al sistema.
- 12-dic-2026 · Decisión del fundador: la densidad es la de Shopify en pantalla ancha (texto de 13 px, controles de 32 px); el celular conserva tamaños de dedo.

- **12-dic-2026 · Prueba del fundador en su teléfono.** Veredicto: «se siente amateur». Se corrige en el sistema, no en la pantalla: listas y fichas propias (`UiSelectOne`, `UiSelectMany`, `UiChip`), una sola lista abierta, la lista dentro de la página en celular, valor elegido como ficha, sin acercamiento ni anillo del navegador al tocar un campo, y agente y persona con voces distintas. La tarjeta «quién es la marca» deja de pedir el slug, ofrece nombre visible y zona horaria como pastillas y pide la subindustria sólo cuando hay industria. Se agrega la industria «Toys & Games». Quedan fuera de este cambio y pasan al auditor: la opción «Global» en países (hoy una marca exige al menos un país en `validation/brand.ts`), la barra superior en celular (cascarón compartido) y que el agente investigue y llene con sólo el nombre (requisito del fundador para el ADR 034).

- **12-dic-2026 · Segunda vuelta del fundador sobre el #437.** Dos correcciones. Lo que la persona envió se veía como texto pegado con puntos: ahora es la pieza `UiAnswers`, cada respuesta bajo su pregunta. Y agregar una sola industria era un parche: el catálogo pasa de 24 a 38 industrias y de 191 a 441 subindustrias (contando «Toys & Games», que entró en el #437), revisado contra las categorías habituales de consumo (electrónica, bebidas alcohólicas, bebés, salud del consumidor, videojuegos, apuestas, tabaco, restaurantes, seguros, transporte, agro, construcción y política), con sus nombres en español para encontrarlas; en el alta se listan por orden alfabético. No se acepta valor libre de industria (decisión del auditor).

## Resultado y retrospectiva

Pendiente. Se llena al cerrar H9.
