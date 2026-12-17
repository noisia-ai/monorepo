# 83 · El constructor de estudios como servicio de Signal

12 de diciembre de 2026 · Propuesta. Depende del [ADR 034](../adr/034-noisia-agents-and-toolset.md) y las [fichas de herramientas](82_NOISIA_AGENT_TOOLS.md). El [apéndice](82_AGENT_EVALUATION.md) recorre una entrega con encuesta y escucha.

**Resultado para la persona.** Desde una pregunta sobre lo que impulsa o frena la decisión, la persona pide un estudio para su equipo. Ve el argumento, puede corregir una página o el estilo y recibe una versión navegable. Esa misma versión origina el PDF y el PPTX. El clip cuenta un hallazgo de la versión en formato vertical. Ninguna salida depende de capturar la pantalla de análisis.

| Componente | Punto de partida | Decisión de diseño |
|---|---|---|
| Resultado analítico | [ADR 033](../adr/033-listening-and-studies-on-shared-corpus.md) y `infrastructure/db/signal-study.ts:1355` | Recuperar el estudio terminado con su corte. Adjuntar una comparación externa sólo con permisos para ambas bases |
| Guion y composición | Constructor individual por caso, receta, fragmentos y motor HTML del kit | Sustituir el programa por caso por un documento estricto y un renderizador común |
| Lector de Studio | `apps/studio/src/app/signal/[outputId]/deck/page.tsx:161`, `apps/studio/src/components/signal/deck/DeckRuntime.tsx:283` y una copia de `deck-stage.js` | Un lector comprueba acceso y entrega el HTML del kit en modo de lectura. El modo y el aislamiento se deben implementar y verificar en el motor común |
| Derivados | Kit de referencia, exportador en #414 y motion en la revisión d2e30e66 | Un trabajo por formato y versión con pruebas de fidelidad. Sin dependencia de una computadora de escritorio |

## Del estudio a la versión entregada

**Separar el contenido de la construcción.** El constructor de cada caso mezcla cálculos, redacción y HTML. El punto de partida está en el [ejemplo ficticio del kit, revisión d2e30e66](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/examples/study-demo/build.py#L113-L127). Allí se resuelve el fragmento y se completan sus campos. La [construcción](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/examples/study-demo/build.py#L189-L198) reúne motor y activos. Esa revisión de `main` sirve como referencia de lectura. En el corte de `develop` falta ese ejemplo y la receta [study-xl](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/slides/recipes.json#L191). El servicio necesita una versión publicada del kit con sus recursos, fijada por SHA y compatible con el contrato. No puede depender de la rama que esté abierta ni ejecutar código enviado por el agente.

**Plan.** Derivar del brief familia, idiomas, método, pregunta, sujeto con mercado y periodo, comparación, destinatario, operador de la escucha y decisión que se quiere tomar. Preguntar sólo lo que falta. Convertir cada pedido en un criterio comprobable con fuente y fecha. Fijar tres frases, una para la pregunta, otra para la respuesta y otra para la acción. En impulso y freno incluir el eje de capas en el libro de códigos. Usar el orden de capítulos de la receta y validar variante, campos, altura y `fits_with` contra el catálogo. El plan puede cambiar con la evidencia.

**La vara de calidad es la herramienta `estudio.contrastar`.** Antes de componer, selecciona aprobados por familia, método, audiencia, alcance, idioma y fecha. Compara el más cercano y, cuando existan, los dos últimos aprobados. Recupera la secuencia de primera versión, comentario, cambio y versión aceptada, además de un contraejemplo marcado como rechazado. Tras renderizar, compara por función de página el ritmo, la densidad, la variedad de fragmentos, galerías, citas y precedentes de las recomendaciones. Devuelve una acción por diferencia importante, la razón y la página afectada. Por ejemplo, sustituir una quinta gráfica repetida por evidencia del canal si esa evidencia existe. Distinguir falta de evidencia de un problema de forma.

El índice local es fuente de curaduría, nunca una carpeta montada en el agente. Sólo material propio autorizado puede mostrarse renderizado. Para aprender de otros encargos usar patrones editoriales aprobados sin identidad, texto, capturas, cifras ni metadatos de esos encargos. Sin patrón compartible, declarar la limitación. No convertir similitud visual en puntuación de calidad. Una entrega puede cumplir todos los chequeos y carecer de interpretación. La comparación orienta la revisión del agente sin imponer una aprobación humana intermedia.

## Documento de estudio

**Contrato propuesto.** Ejemplo sintético de una página dentro del documento interno. Los nombres simbólicos se resuelven en el servidor antes del render. El agente produce campos tipados, nunca HTML, CSS, rutas de archivos ni instrucciones de ejecución.

```json
{
  "versionContrato": 1,
  "revision": 3,
  "padre": 2,
  "kit": {"version": "d2e30e66", "receta": "study-xl"},
  "idiomas": ["en-US", "es-MX"],
  "metodo": {"nombre": "impulso_y_freno", "version": 1},
  "tema": {"nombre": "Tinta de costa", "revision": 2},
  "corte": "escucha de noviembre",
  "contrastes": ["Entrega en noviembre"],
  "audiencia": "participantes autorizados",
  "pedidos": [{"nombre": "comparar canales", "origen": "objetivos del brief", "fecha": "2026-12-01"}],
  "paginas": [{
    "orden": 4,
    "fragmento": "chapter-dashboard",
    "funcion": "datos",
    "campos": {"titulo": {"en-US": "Channels in November", "es-MX": "Canales en noviembre"}},
    "cifras": [{"medida": "proporcion", "valor": 0.4, "base": "conversación recolectada en noviembre", "origen": "distribución por canal"}],
    "citas": [],
    "activos": [],
    "pedidos": ["comparar canales"]
  }]
}
```

Persistir también tesis, argumentación, atribución, sección, variante, alcance de cada fuente y referencia a la edición humana. El servidor fija SHA completo, huellas del corte, activos, fuentes, motor y salidas. Cada cita enlaza al pasaje exacto de la pieza autorizada, canal, URL, fecha, idioma y traducción opcional separada. Una recomendación conecta acción, precedente real e ilustración. Para galerías usar publicaciones permitidas y anonimizar si la distribución es pública. Logotipos con procedencia y fecha, todos o ninguno por lámina. Aplicar la revisión del tema de 83 con logotipo, composición, acentos, tipografía, íconos y estilo de imagen autorizados. Mantener escala y colores semánticos comunes. Cotizar aparte cualquier imagen nueva. El servicio de movimiento recibe únicamente escenas verificadas del estudio.

## Un solo renderizador

Validar primero el JSON, la procedencia y los derechos. En el estudio de cliente, la única cifra absoluta de volumen es la conversación total recolectada, con etiqueta explícita. Las demás se expresan como proporciones con base en palabras. Esta regla editorial del estudio conserva intactos los conteos por etiqueta y opción en Studio. Verificar que cada título de hallazgo se sostenga, que el canal coincida con la tesis y que ninguna cita se haya inventado o combinado. Las citas que se publican se comprueban literalmente. Esto no cambia la regla de etiquetado del motor.

El renderizador encaja los campos escapados en fragmentos permitidos y enlaza el motor, los estilos y los activos del kit fijado. Guarda un HTML inmutable por versión e idioma. La ruta `/signal/[outputId]/deck` comprueba sesión, marca y publicación y sirve ese mismo HTML aislado, con recursos autorizados y sin scripts ajenos al kit. Usar el `deck-stage.js` del kit en modo de lectura y retirar en la futura implementación la copia de `apps/studio/public/deck/deck-stage.js` y el armado paralelo con `DeckSlides`. Comparar la huella del HTML servido y la usada para los derivados. Nunca convertir la pantalla de Studio en el informe.

En un proceso aislado con Chromium y fuentes fijadas, ejecutar los controles de [qa-study](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/builders/qa-study.py#L39), registrar qué omitieron y por qué, y examinar cada página renderizada a 1920 × 1080 y cada página del PDF. Validar enlaces, texto cortado, densidad, contraste y fidelidad visual. Una prueba obligatoria omitida impide publicar esa versión. Mantener el PDF navegable del estudio y generar HTML portátil o PPTX sólo a pedido. El [PR #414](https://github.com/noisia-ai/monorepo/pull/414) propone el exportador HTML a PPTX. Consumir esa misma implementación cuando esté disponible en el kit fijado. Hasta entonces informar formato no disponible. No duplicarla ni sustituirla con el constructor comercial.

**Versiones.** Conservar por revisión JSON, parentesco, SHA del kit, artefactos, informe técnico, comparación editorial y comentarios ligados a página y campo. Una corrección crea versión nueva con diferencias. Antes de publicar comprobar derechos y envío sobre esa versión. Retirar acceso a archivos derivados si se revoca el permiso. Una construcción fallida preserva el último informe autorizado.

## De la pregunta a las láminas

1. **Elegir método y datos.** `estudio.preparar` busca primero un resultado vigente con la misma pregunta, sujeto, corte y método. Una nueva corrida usa `costo.cotizar_paso` y `estudio.ejecutar` con el envío acotado del operador. Cambiar el título o los colores nunca dispara el motor. Para la encuesta, `datos_externos.unir` aporta una tabla comparativa independiente y conserva la procedencia y la base de cada porcentaje. El estudio existente sigue siendo reproducible sin ella.
2. **Elegir piezas.** Para un estudio completo usar [study-xl](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/slides/recipes.json#L191-L223). Abrir con `cover-study` e `index`. Repetir por capítulo `subcover`, `chapter-dashboard`, `journey`, dos `three-readings` y `campaign-panel`. Cerrar la comparación con `subcover`, `brand-cards` y `brand-heatmap`, seguida por `subcover`, `where-to-act`, `next-phase` y `closing-light`. A falta de comparación legítima elegir otra estructura permitida o marcar el plan incompleto. Nada de completar espacios con cifras inventadas.
3. **Escribir primero la página.** `estudio.componer` convierte pregunta, respuesta y acción en un argumento. `estudio.llenar_lamina` elige variante por función y carga campos del catálogo. El tablero del capítulo necesita cuatro indicadores con base y una curva. La página parcial del JSON anterior aún no sería publicable. Bajo cada dato guardar la referencia a medida, filtros, unidad, momento del corte y regla de redondeo. Una proposición del agente nunca sustituye la cifra calculada.
4. **Titular al final.** Según las [reglas del 7 de diciembre](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/COPY_RULES.md#L124-L146), la página transaccional nombra medida y sujeto, por ejemplo *Distribución de motivos por canal*. En una página de interpretación, el título dice lo que se comprueba allí, por ejemplo *La entrega aparece con más frecuencia en la encuesta*. Una cláusula breve con sujeto. No inferir intención, causalidad ni tendencia de una diferencia puntual.
5. **Poner evidencia y acción.** `estudio.verbatims` busca soporte literal dentro del mismo canal y periodo. `estudio.ilustrar` encuentra un precedente real para cada recomendación y un recurso visual permitido. La galería se arma sólo con capturas autorizadas, origen y fecha. Anonimizar para difusión pública y omitir si no se puede acreditar el derecho. Una imagen generada jamás se usa como registro de un hecho.
6. **Revisar y publicar.** `estudio.verificar` revisa contenido. `estudio.versionar` fija el documento. `estudio.renderizar` produce la vista previa y derivados. Contrastar las páginas, verificar salidas y, si hay correcciones, crear una revisión hija. `estudio.publicar` cambia qué versión es visible a la audiencia elegida. `estudio.compartir` registra la entrega por separado. Una vista previa no envía nada.

### Qué exige la vara editorial

| Comprobación | Evidencia exigida | Si falta |
|---|---|---|
| Pregunta y respuesta | El capítulo responde un pedido del brief. Indica qué cambia en la decisión y por qué | Reescribir o retirar el capítulo |
| Densidad y ritmo | Comparación página a página con aprobados. Alternar datos, lectura, galería y acción cuando lo justifique el argumento | Señalar repeticiones de barras, notas decorativas o cierres idénticos y proponer una pieza distinta |
| Interpretación | El hallazgo explica el patrón, las divergencias y una limitación de la lectura | No reemplazar la interpretación con una lista de porcentajes |
| Recomendación | Acción ligada al hallazgo, límite del método, precedente comprobable e ilustración | Mantener la hipótesis identificada y dejar fuera el precedente no probado |
| Cifras | Conversación total recolectada y proporciones con su base en palabras. Mismo criterio en notas, textos alternativos, objetos de gráfica, subtítulos y audio | Retirar muestras, conteos internos, embudos y detalle operativo del paquete de cliente |

La métrica de volumen procede de la vista gobernada de Signal. El [procedimiento del kit para búsquedas](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/DATA.md#L873-L888) puede contar una misma mención en más de una búsqueda. Conservar esa diferencia como antecedente metodológico. Para esta entrega, usar raíces únicas del corte autorizado, sin sumar búsquedas, etiquetas ni respuestas de encuesta. Si no se acredita el total recolectado, omitirlo. Los conteos por etiqueta y opción de la pantalla de Signal permanecen disponibles en su contexto.

En [T&B de R16](PROMPT_LOOPING/PLAN_R16_ESCUCHA_ESTUDIO.md), distinguir dirección, objetivo y uso literal o irónico. Agrupar impulso y freno del mismo motivo, conservar tensiones, distinguir alternativas y comprobar la capa con evidencia literal. Sin soporte marcar `unclear`. La asignación de categoría por mención sigue ADR 015. Requerir una cita en el entregable no exige juicio de Claude por fila.

Una cita elegida tiene un intervalo contiguo verificable en el original autorizado, idioma, enlace, red y fecha. No combinar pasajes ni retocar ortografía. Una traducción se muestra aparte. Si la redacción de identidad impide mantener un tramo literal seguro, elegir otro. Una encuesta privada sin derecho de cita aporta sólo agregados, aunque se conozca su texto. Una publicación de cliente sin referencia verificable al original se entrega sin extracto ni enlace personal. Antes de habilitar extractos se necesita revalidación por pieza al servir, como exige la [revisión 79](79_SECURITY_AUTHZ_REVIEW_2026-12.md).

## Tema por cliente como dato

`tema.leer` resuelve el tema base del kit, luego la versión de organización, la de marca y finalmente la excepción del estudio. Una propiedad ausente hereda. Para quitar un recurso se exige una operación explícita. `tema.proponer` crea una variante privada y enseña portada, tablero, tabla, página de acción y fotograma vertical. `tema.aplicar` fija el predeterminado para documentos nuevos mediante un envío de quien tenga esa facultad. Cada estudio publicado conserva su versión resuelta.

Ejemplo de datos ficticios. Todos los nombres de recursos se eligen de una biblioteca autorizada. El servidor fija sus huellas y licencias.

```json
{
  "nombre": "Tinta de costa",
  "revision": 2,
  "cabecera": {"logo": "Emblema de ola", "composicion": "compartida"},
  "paleta": {"acento": "#30457D", "fondo": "#FAFBFD", "texto": "#192038"},
  "tipografia": {"titulos": "Familia editorial", "cuerpo": "Familia de lectura"},
  "iconos": {"juego": "Trazo redondo", "alternativa": "Base editorial"},
  "imagen": {"estilo": "documental_claro", "luz": "manana", "encuadre": "medio"}
}
```

- **Logotipo y colores.** Sanitizar el activo en la carga, quitar contenido activo y referencias externas, conservar proporción, altura óptica y área de reserva. Para marcas comparadas usar logos oficiales con origen verificable o nombres en texto para todas. La paleta del cliente controla acentos y superficies. Respetar contraste, distinción de categorías y [semántica de valencia](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/CHARTS.md#L227-L235). Reservar ámbar para el semáforo y acompañar el color con texto o forma.
- **Fuentes e íconos.** Validar glifos, cursivas, pesos, derecho de incrustación y alternativas para oficina. Recalcular cortes de línea sin alterar la escala. Un término conserva ícono y color entre páginas. Resolver la ausencia antes de renderizar y mostrar la sustitución. No aceptar CSS, fuentes remotas ni SVG ejecutable enviado por el modelo.
- **Imagen.** El perfil fija un acabado compatible con [HUMAN_SIGNALS VII.1](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/HUMAN_SIGNALS.md#L576-L604). Fotografía documental en locación, personas adultas con color moderado, entorno reconocible desaturado y luminoso, grano fino. Sin letreros legibles, logos ni poses de catálogo. Variar cámara, acción, cantidad de personas, rostro, emoción y lugar según el hallazgo. El tema puede elegir entre perfiles revisados. Cotizar antes de generar. Etiquetar procedencia y distinguir ilustración de evidencia en todos los formatos.
- **Aplicación.** El servicio compila propiedades permitidas a variables del motor, al mapa de recursos y a la composición de movimiento. Una corrección de color invalida salidas visuales de esa versión, manteniendo los cálculos. Si una licencia vence, suspender los derivados afectados y ofrecer otra revisión con sustitución documentada.

## Entrega desde el servidor

Cada trabajo recibe versión, formato, idioma y audiencia resueltos por el servidor. Un proceso aislado de Linux con directorio temporal privado, CPU, memoria y tiempo limitados descarga sólo recursos autorizados por huella. Cargar Chromium, fuentes con cursivas, Python, bibliotecas de PDF y presentación y el motor de video en imágenes fijadas. Resolver `CHROME_PATH` y `NOISIA_FONT_DIR` en el contenedor. No depender de rutas personales, Keynote, archivos locales de secretos ni red libre. Separar la generación de activos de pago del proceso que renderiza.

| Salida | Construcción y distribución | Prueba antes de ofrecerla |
|---|---|---|
| En línea | Servir el mismo HTML validado en un visor aislado con rutas de recursos relativas, política de contenido restrictiva y sólo scripts del kit fijado. Reautorizar página, recurso y descarga desde Studio. Apertura por capítulo con enlace protegido | Comparar la huella del HTML, navegar por teclado, abrir desde móvil, revisar tabla accesible y comprobar revocación en otra pestaña |
| PDF | [Chromium sin interfaz](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/builders/build-pdf.mjs#L31-L54) sobre ese HTML, seguido de [navegación interna](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/pitch-kit/builders/pdf-nav.py#L3-L5) | Revisar cada página, enlaces internos y externos, texto, fuentes y portada al comprimir |
| PPTX | Consumir el exportador HTML de #414 integrado en el kit. Conservar texto, cajas y líneas editables. Representar curvas complejas con imágenes cuando corresponda e indicar las limitaciones | Abrir y volver a renderizar con LibreOffice sin interfaz, comparar página por página con la referencia y revisar fuentes, edición, notas, enlaces y recursos incrustados |
| Clip | Compilar escenas desde la revisión y el tema en el [esquema social](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/motion/src/schema.ts#L213-L237). Renderizar MP4 vertical privado a 1080 × 1920 | Validar encuadre seguro, subtítulos y transcripción, sincronía, duración, licencias, ausencia de cortes y concordancia con el estudio |

**Ejemplo de clip de 30 segundos.** De 0 a 5 s presentar la pregunta. De 5 a 10 s ubicar periodo, canales y conversación recolectada en la única escena de base. De 10 a 20 s mostrar la comparación con los dos denominadores en palabras. De 20 a 27 s explicar la decisión que orienta. De 27 a 30 s cerrar con el acceso autorizado al estudio. Para la composición social actual usar de tres a ocho escenas y una base. Cada cifra lleva su nota. Si sólo hay encuesta y falta la base de menciones exigida por el [esquema actual](https://github.com/noisia-ai/monorepo/blob/d2e30e66/packages/motion/src/schema.ts#L69-L93), ofrecer guion o una plantilla futura de encuesta. Nunca fabricar una base de escucha. Confirmar disponibilidad de la licencia del motor de movimiento en el servicio. Audio opcional con derechos y recibo si genera gasto.

**Permisos de entrega.** Publicar define la revisión y audiencia. Compartir crea una concesión de versión, destinatario, formatos y vigencia comprobada en cada acceso. El enlace nunca sustituye la sesión ni las facultades sobre la marca. La lectura del informe no autoriza descargar originales, editar, compartir, descargar diapositivas ni ver un clip privado. Ofrecer enlaces que requieren sesión por defecto. Un MP4 o PDF que ya salió del servicio no se puede recuperar. Para una distribución que exige revocación completa ofrecer sólo lectura alojada. No subir automáticamente a redes sociales.

**Caché y fallos.** Separar por organización, marca, audiencia, permisos y versión de derechos. Dentro de esa partición usar huellas de documento, cortes, tema resuelto, activos, idioma, kit, imagen del renderizador y formato. Revalidar antes de reutilizar, nunca cachear un enlace firmado como permiso. Guardar por derivado los estados pendiente, en construcción, validado, fallido o retirado. Publicar el resultado atómicamente después de verificarlo. Si falla el PPTX, reintentar sólo ese derivado y mostrar cuáles están disponibles. Si la entrega exigía todos los formatos, mantenerla pendiente. No sustituir una versión distribuida hasta el envío correspondiente.

**Prueba de aceptación.** Con los mismos datos ficticios y revisión, repetir el trabajo en un contenedor limpio. Comparar manifiesto, contenido, huellas del HTML y revisión visual de las salidas, descontando metadatos variables del empaquetado. Cambiar sólo el tema y comprobar que los números y las citas permanecen. Retirar una fuente, abrir desde otro rol y repetir desde caché. Ninguna salida afectada debe seguir disponible.

## Base disponible para el ensayo del constructor · 15 de diciembre

La galería del equipo enlaza a `/ui/study`. El ejemplo de entrega en bicicleta es ficticio, en español e inglés. Usa la portada de estudio, las cuatro capas de Triggers & Barriers, cuatro motivos y una página de acción. No hay estudios reales, citas, cifras ni marcas de clientes. El ensayo sintético con estudios guiados se adelanta a la aceptación de la semana del 22. La galería conserva su ejemplo independiente.

**Contrato.** `apps/studio/src/lib/study-preview/render.ts` recibe un documento de cuatro páginas con revisión, idioma, títulos, texto legible y campos del catálogo. Comprueba el orden de la receta y rechaza campos ausentes, inesperados o reservados. La compilación escapa el texto. La plantilla y el activo de las capas proceden de Pitch Kit. El gráfico conserva el rótulo interior en inglés del original. La receta breve de ensayo aún no pretende cubrir un estudio completo.

**Tema.** La llamada interna `renderTriggersAndBarriers(documento, capas)` recibe las capas autorizadas en orden, desde organización hasta estudio. Cada una lleva revisión y valores opcionales de logo, acento y juego de íconos. Un cambio de acento conserva los colores de impulso y freno. El ejemplo permite alternar el tema del kit y una identidad sintética con emblema Iconoir. El navegador sólo puede elegir entre esos dos perfiles. La carga de activos y la resolución de capas de clientes reales quedan fuera de este ensayo.

**Reproducibilidad.** `kit.lock.json` fija el commit `7eb4ee1f2420f6a99231bb0f603b6c230d51b9bf` y comprueba cada entrada por SHA-256. Studio contiene los 14 recursos de esa revisión en `apps/studio/study-kit` fuera de la carpeta pública. Next empaqueta esas copias y tres fuentes locales. El lector no consulta el árbol de trabajo de Pitch Kit. Para actualizarlo, extraer cada entrada del commit elegido con `git show`, revisar las diferencias y renovar el manifiesto y las copias en el mismo PR. La galería también corre si cambia el kit de autoría. El motor conserva sus tres hojas enlazadas en orden y usa Google Sans local. El HTML lleva sus propios recursos. El manifiesto separa la huella de contenido de la de salida. Si cambia un recurso hay que revisar el cambio de versión y volver a renderizar. El lector responde sin contenido si falla la comprobación.

**Acceso.** La página y el documento del marco comprueban por separado el rol de equipo. El marco tiene origen opaco, no guarda la respuesta en caché y sólo tiene permitido ejecutar el guion con su huella. El navegador y el visor intercambian únicamente el número de página. No hay publicación ni enlaces a derivados.

**Prueba.** Desde la raíz, `node --test scripts/studio-ui-browser.mjs` ejecuta el render en Chromium en el trabajo Linux de galería. Para WebKit local usar `STUDIO_BROWSER=webkit node --test scripts/studio-ui-browser.mjs`. Se comparan las huellas, se prueba la ruta del marco sin sesión y con ambos roles y se recorre el documento. Las imágenes quedan en `studio-ui` con prefijo `study-`. Se prueban los dos temas, 1440 y 390 px y las cuatro láminas a 1920 × 1080. PDF, PPTX, clips y publicación quedan fuera de la base.

## Antecedente del 16 de diciembre · publicación del ejemplo

La primera prueba de `/brands/[slug]/studies/online` permitía elegir el tema de una edición de ejemplo. Desde la integración con el estudio guiado, la ruta sólo publica revisiones de un estudio terminado. El ejemplo permanece en la galería. La migración 0334 almacena una edición vigente por espacio con el manifiesto de kit, receta, tema resuelto, idioma y huellas. Guarda también una copia comprimida del render autocontenido y la lectura móvil. El visor comprueba las huellas y muestra esa copia aunque la galería haya cambiado de versión. Se aísla en un marco opaco, sin recursos de red, con el guion autorizado por huella.

Para compartir se necesita el correo de una persona activa que ya tenga permiso de cliente en esa marca. El equipo copia el enlace para enviarlo. La parte secreta viaja en el fragmento y se entrega en el cuerpo de la acción de lectura con sesión. Sólo persiste su SHA-256. Si se pide iniciar sesión, abrir de nuevo la liga recibida al terminar el ingreso. La vista de cliente requiere enlace incluso con sesión. La concesión dura siete días, queda ligada al destinatario y a la fecha de alta del permiso y se reemplaza al crear otra para la misma persona. Para revocarla se usa el mismo correo. Retirar la edición revoca todos sus enlaces en la misma transacción. Publicar de nuevo no reutiliza enlaces. El retiro bloquea lecturas posteriores. No puede recuperar el documento que alguien ya recibió.

La galería del equipo sigue independiente. La prueba del lector reproduce publicación, copia, cuatro páginas, revocación y retiro con transporte sintético. La suite PostgreSQL desechable cubre los permisos y la persistencia. La aceptación con datos reales queda a cargo del auditor.

## Compilación del estudio guiado

La secuencia study-xl de `d2e30e66` se fija en `kit.lock.json` con la hoja de componentes del mismo commit, sin comentarios. El visor conserva el motor fijado de la galería. Los fragmentos de datos de `slides.ts` usan las piezas del kit. Hay veintiuna páginas para los dos motivos con más respaldo que tengan evidencia verificable. Las fichas comparan motivos de la misma población. No atribuir ninguna de esas fichas a una marca competidora. Un solo mes se muestra como observación aislada. Se proponen pruebas, sin inventar precedentes.

El servidor separa el material del autor de las medidas y de los originales. Cada página con proporciones conserva numerador, denominador, etiqueta, medida, corte y redondeo en el documento privado. Rechazar la edición si faltan dos motivos distintos con dos citas cada uno. Una capa sin prueba literal queda como `unclear`. El modelo sólo entrega prosa, vínculos con las preguntas y acciones. La validación estructural no demuestra por sí sola la calidad de una interpretación.

La receta usa `NOISIA_STUDY_XL_MODEL` (por omisión Opus 5.5), `NOISIA_STUDY_XL_INPUT_USD_PER_MTOK` y `NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK` para las tarifas y `NOISIA_STUDY_XL_CAP_MICRO_USD` para el tope. Sin tarifas válidas se conserva la lectura y no se inicia la escritura. Ni la edición ni la publicación necesitan repetir la llamada.

### Edición guiada en Studio

Aplicar 0335 después de 0334, antes de desplegar. El servidor de Studio necesita Chromium de Playwright 1.66.0 y sus bibliotecas Linux. Usar `pnpm exec playwright install --with-deps chromium` en la construcción de la imagen con `PLAYWRIGHT_BROWSERS_PATH` accesible al usuario de ejecución. CI usa el navegador del trabajo de recorrido. Si falla la impresión, no se publica.

En Estudios, abrir el estudio guiado desde el brief y medir el plan. En Gestión, abrir Estudio en línea y elegir el estudio terminado. La estimación corresponde a una sola escritura. El servidor reserva antes del envío. Ante una respuesta desconocida, conservar el registro y conciliar la entrega antes de repetir cualquier gasto. La vista previa permite cambiar portada, redacción, hallazgos, pregunta por capítulo y acento. Guardar crea una hija sobre la revisión vista. La publicación recompila esa revisión, coteja el manifiesto e imprime el mismo HTML autocontenido sin conexiones externas. El PDF y su huella se guardan en la misma publicación que el visor.

El enlace identifica un permiso de una sola persona. Al leer o descargar se verifican de nuevo la sesión, la autorización vigente y el enlace. La evidencia se valida al publicar. Un cambio del mapa no retira una publicación previa. Retirar corta ambos accesos, incluso si se repite la petición de descarga. Los archivos que alguien ya guardó en su equipo quedan fuera del alcance de la revocación.

### Recuperación y operación de 0335

El servidor fija `NOISIA_STUDY_CAP_MICRO_USD` (opcional) al crear. La autoría comparte el gasto del estudio. Al pulsar Continuar se calcula un margen nuevo en el servidor y se envía el paso una vez. El recibo cobra el uso real aunque resulte mayor que la previsión. Un rechazo HTTP no cobra. Un borrador pagado inválido conserva su recibo. Ambos permiten solicitar otro intento desde el estudio.

Una entrega incierta bloquea la repetición. Conciliar con el modo `study-reconcile` del operador de escucha, usando la referencia del proveedor y la marca exacta `edition_xl:sent:N`. Tras un reinicio sin respuesta final la conciliación de un envío aún marcado como enviado espera tres minutos, más que el tiempo máximo de la petición. Conciliar por sí solo nunca pone trabajo en cola.

En Railway usar `RAILPACK_NODE_PLAYWRIGHT_INSTALL` para incluir el navegador. Para una imagen propia basta Chromium y sus dependencias. No se fuerza `executablePath`. Si falta Chromium se guarda la revisión y el equipo ve el motivo. Tras instalarlo se puede publicar la misma revisión sin pagar otra escritura. Al retirar se eliminan los bytes del PDF y se conserva la huella.

### Edición descargable y operación de 0336

Aplicar `0336_study_editable_presentations.sql` después de 0335 y antes de desplegar Studio. Conserva las publicaciones históricas con su PDF. Para una nueva publicación, el servidor abre la revisión sellada en Chromium sin red. En esa misma página imprime el PDF y captura los renglones, los tramos tipográficos, los vínculos y las formas. El PPTX lleva un fondo por lámina y los elementos gráficos complejos a doble resolución. Las curvas quedan detrás de los rótulos editables. El servidor necesita las dependencias de producción del lockfile (incluido PptxGenJS, MIT), el kit con sus fuentes y Chromium como en 0335. Para editar con las mismas métricas, el equipo del lector debe tener Google Sans, incluidas las variantes Medium y Bold.

Se guardan ambos archivos en la misma operación que la publicación. Se verifica la huella de la fuente y la de cada archivo. Una conversión fallida deja la revisión lista para volver a pulsar Publicar sin repetir la redacción. El mismo vínculo y los mismos permisos rigen las dos descargas. Al retirar se revocan los vínculos y se eliminan ambos binarios, incluso si retira una versión anterior del servidor. Las huellas quedan para auditoría. Una copia ya descargada queda en poder del destinatario.

El recorrido de CI utiliza sólo datos sintéticos. Comprueba la reproducción byte a byte del PPTX, el texto nativo y las citas, las propiedades y notas, el tamaño de las imágenes y los límites de los cuadros tras la conversión con LibreOffice Impress. Poppler rasteriza los dos PDF a 1920 × 1080. Se cuenta un píxel si la diferencia absoluta en algún canal RGB supera 32 sobre 255 para tolerar el suavizado de contornos. Falla si una sola lámina supera el 2 % de píxeles distintos. Sólo CI necesita Impress, Poppler, fontconfig y el descompresor WOFF2.
