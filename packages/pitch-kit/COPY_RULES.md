# Copy rules — every word on a Noisia deck passes through this

> Noisia ya es un negocio complejo. **La press no.** Cada texto que va a una slide se
> escribe simple, humano y client-ready. Adaptado del skill Humanizer
> (github.com/alexdcd/Mafia-Claude-Skills) + reglas de Noisia. Esto es **obligatorio**:
> el skill `noisia-pitch` corre todo el copy por aquí antes de renderizar.
>
> Ver también **`LEARNINGS.md`** (reglas de campo: terminología política MX, "jugadas"→estrategias, no nombrar herramientas, voz del público ≠ social listening, pricing, etc.).

## 0. Sanitización client-ready (lo más importante — regla dura)

El cliente ve **solo su mensaje**. Nunca dejes en la slide:
- **Propósito / navegación de la slide.** Ej. el header decía "cómo crecemos juntos" — eso describía la función de la slide, no es copy. ❌ "Slide de cierre", "Aquí explicamos…", "como veremos a continuación", "en la siguiente slide".
- **Etiquetas internas / meta.** ❌ `{{PLACEHOLDER}}` sin rellenar, `[slide: …]`, comentarios `<!-- … -->`, `data-label` describiendo el tema (es metadata de navegación; no se renderiza, pero no lo uses como copy), nombres de tier como adorno ("FOUNDATION TIER").
- **Notas del proceso/IA.** ❌ "Entregables: (ver KB)", "TODO", "ejemplo:", "nota interna", "confianza del modelo", instrucciones a ti mismo.
- **Emojis** y signos decorativos en nuestro copy. Una cita real con emoji se deja tal cual (§2.7).
- **Header derecho y footer, resueltos.** Donde la slide tiene dato, el footer izquierdo es la
  acotación de dónde sale ese dato (`.slide-footer.with-note`): una línea, la base en palabras, nunca
  el método ni un conteo. La línea `noisia · social intelligence architects` va solo donde no hay
  referencia que dar: la portada, una subportada, lo comercial salvo la slide con una cifra y su fuente. El derecho lleva `NN / TOTAL`. El header
  derecho lleva la marca `noisia.ai`, o bien, en un deck con secciones, una etiqueta corta de
  sección o el mercado y el año. Lo que nunca lleva es el propósito de la slide, ni la misma
  frase del eyebrow o del título. Una sola convención por deck, elegida en la portada y sostenida
  hasta el cierre.

- **Nada que revele intención comercial de análisis.** No nombres el *framing* del entregable: "subcategoría", "categoría", "monitoreo de categoría", "share of voice de la categoría" delatan que vendemos análisis de categorías. Escribe sobre el sujeto (la marca, la conversación, el mercado), no sobre el método de venta. Ej. ❌ "The category got louder" → ✅ "The conversation got louder this month".

- **Calibra el vocabulario por audiencia (matiz al "vende la pregunta, no el método").** El default sigue siendo la pregunta, no el método: para un C-level o cliente final, cero jerga de framework. **Pero si el público es una agencia, un partner o un equipo interno que ya habla el marco**, los términos T&B en inglés son válidos y hasta esperados en eyebrows y headers: `trigger`, `barrier`, `top trigger`, `top barrier`, `CX`, `pros y cons`, `conclusiones de t&b`, `Empuja (trigger)`. No los metas en el título ni en el cuerpo (ahí la idea se dice en humano); van en la etiqueta de sección. Decide el registro por quién recibe el deck, no por costumbre.

  **En el estudio entregado, el método se nombra, y en inglés.** La slide del marco se titula con
  el nombre de la metodología en su idioma original, en decks de cualquier idioma: Triggers &
  Barriers, Journey Friction Mapping. Es lo que la vuelve reconocible de un estudio a otro. Esto
  aplica al entregable; en una propuesta o un deck de venta sigue mandando vender la pregunta y no
  el método (`AGENTS.md`, regla 8).

  **Una excepción anotada en el registro de un caso no es canon.** Esta regla llegó al kit por una
  decisión explícita, no porque un caso la usara. Un agente que lee el `PROVENANCE_AND_CHANGELOG.md`
  de un caso anterior hereda sus decisiones de alcance, no sus excepciones.

Antes de exportar: lee cada slide como si fueras el cliente. Si una palabra no es para él, fuera.

> El contrato que ordena todo el sistema es **`CANON.md`**. Íconos y layouts también son reglas: **`ICONS.md`** (Iconoir para semánticos + Simple Icons para marcas, nada dibujado a mano) y **`LAYOUTS.md`** (las dos formas canónicas: Reporte y Estudio T&B).

### Una palabra vetada por el cliente se cuenta, pero no se escribe

Si el cliente veta una palabra que además es evidencia (en un caso, era exactamente el lenguaje de su
primera hipótesis), **no se excluye en la query**: excluirla borra la evidencia. Se cuenta y se lee
como cualquier otra; en el deck se escribe con sinónimos; las citas que la contienen no entran a una
slide; y la palabra va en el `names.txt` del caso para que `builders/leak-check.py` la encuentre
también en las notas del orador.

### Nada del contexto del brief llega al deck, tampoco a las notas

El deck lleva el estudio: datos, hallazgos, citas verificadas, recomendaciones, método, límites y
preguntas a validar. **Nada de lo que se le contó al agente para hacerlo.** Quién pidió qué
hipótesis, el proveedor de la encuesta, un patrocinio dicho en privado, lo que pasó en la reunión
anterior, palabras de proceso como "lo que pediste" o "alcance pendiente". Dos casos distintos lo
filtraron, y en los dos estaba también en las **notas del orador**, que viajan dentro del HTML
aunque nadie las vea en pantalla.

Se verifica con herramienta, no a ojo: `builders/leak-check.py`, con una lista de nombres del caso
en un `names.txt` que vive en la carpeta del caso y nunca en el repo. Si encuentra algo, el build
no sale.

Aplica también a los chips de revisión y a cualquier marca de trabajo dentro del HTML: nombres de
personas del cliente, presupuestos, quién pidió qué, si un dato es público o no. **Si algo solo se
supo en una reunión, no va, aunque sea cierto.** En un estudio, un patrocinio mencionado en la
reunión que no era público se quedó fuera del deck por esa razón.

## 0.5 Posicionamiento, no solo estilo

Tres reglas que vienen de feedback de cliente y que cambian el sentido de la slide, no su forma:

- **No somos social listening.** El foco es la **voz del público**, o del consumidor, o del
  electorado según el caso. El monitoreo de redes es el medio, no lo que se vende. Por eso el
  verbo de Noisia es **analizamos** o **procesamos**, nunca "escuchamos": vamos después de la escucha,
  y tiene que sentirse que las vimos todas. Como verbo y en prosa, "analizadas", no "escuchadas" ni
  "leídas". **Como cifra, nunca**: el conteo de menciones analizadas y el de la muestra no van en
  ninguna slide, tampoco en el método (`DATA.md` §25).
- **Nunca "jugadas".** No se dice así en México. Usa estrategias, decisiones o movimientos.
- **Las slides de proceso explican cómo trabajamos con el cliente**, no el método interno. Y
  "lectura" como sustantivo no se entiende: di reporte o diagnóstico.

El vocabulario por terreno, incluida la tabla de terminología política MX y su nota de protección
legal, vive en `LEARNINGS.md`. Léelo antes de escribir para un terreno nuevo.

## 1. Español mexicano — NO traduzcas tecnicismos ni modismos

Si la press va en español, **mantén los anglicismos que en México se dicen en inglés.** Traducirlos suena a manual ajeno.

| ✅ se queda en inglés | ❌ no lo traduzcas a |
|---|---|
| Dashboard | "Panel de control" |
| Insight / insights | "perspectiva" |
| Brief / briefing | "informe" |
| Performance | "desempeño" (en marketing) |
| Funnel | "embudo" (salvo que el cliente lo pida) |
| Awareness | "conciencia de marca" |
| Social listening | "escucha social" (úsalo solo si el cliente lo usa) |
| Engagement, share, retainer, benchmark, corpus, trigger, barrier, target | — déjalos |

Regla: usa el término como lo usa **el cliente y su categoría**. Ante la duda, el inglés técnico estándar. Castellano para todo lo demás. No "mexicanices" de más ni traduzcas de más.

## 2. Humanizer — quita las marcas de IA

**Palabras/muletillas prohibidas** (ES + EN): además/additionally, crucial/clave/pivotal, profundizar/delve, potenciar/enhance, fomentar/foster, robusto, sinergia, en el corazón de, un testimonio de, no solo… sino…, en aras de, cabe destacar, en resumen, en conclusión, vibrante, integral, holístico, aprovechar/leverage, desbloquear/unlock, transformar (como cliché), "stands as / serves as".

**Patrones a evitar:**
- **Significancia inflada.** Di el hecho, no su grandeza. ❌ "Esto representa un hito que redefine…" ✅ "Esto cambia X."
- **Regla de tres forzada.** No metas todo en triadas para sonar completo.
- **Copula de relleno.** ❌ "se posiciona como / funge como" → ✅ "es / tiene".
- **Em dashes y negritas mecánicas.** Usa comas y puntos; negrita solo si es estructural.
  Esta es regla dura y se verifica, no se revisa a ojo: antes de entregar, `grep -c '—' index.html`
  tiene que dar `0`, incluido el `<title>`. Es la huella de IA que el lector detecta primero.
- **Gerundios de relleno.** ❌ "destacando, reflejando, mostrando…" → afirma el hecho.
- **Conclusiones genéricas optimistas.** Cierra con un hecho o un siguiente paso concreto, no con "el futuro es prometedor".
- **Filetes y adornos de acento.** Un borde vertical de color a la izquierda de un título lo
  detecta un cliente como marca típica de IA. Igual que cualquier decoración que no aporte dato.
- **Títulos con colon-reveal.** Nadie habla así. ❌ "The screen, mapped: every pull casts a shadow" / "X: subtítulo dramático" → ✅ frase natural declarativa: "Every pull the screen creates has a matching barrier".
- **Frase repetida en la misma slide.** El eyebrow, el header derecho y el título **no** dicen lo mismo. ❌ "how a decision reads" en los tres → cada uno distinto y natural.

**Lo que sí queremos:** frases de largo variado, una opinión/postura clara, lenguaje concreto y específico, y la voz directa de Noisia (sin vender de más). Citas literales sin maquillar (la imperfección es información — regla de `kb/03-process/delivery-format.md`).

## 2.4 El título dice lo que la slide prueba

Dos clases de slide, dos clases de título (decidido el 7 dic 2026):

- **Slide transaccional**, pura data cuantitativa (el panorama, el reparto por red, una tabla de
  volumen): **título descriptivo**, que dice qué se mide y sobre qué. En una slide de navegación el
  título dice dónde estás: "Resumen ejecutivo", "Los temas de la conversación".
- **Slide con insight: título de insight**, el hallazgo que la slide prueba.

**La slide se escribe primero y el título al final.** El título sale de lo que la slide muestra y
se tiene que poder probar mirándola, sin buscar. Escribirlo antes y llenar la slide después es lo
que deja una slide confusa, donde el lector busca por qué el título dice eso.

**Voz de reporte, no de billboard**, en español y en inglés: una cláusula, unos 78 caracteres, sin
antítesis ("no es X, es Y"), sin remate ni juego de palabras. **Cada cifra lleva su sujeto dentro**:
"4 de cada 10 reseñas de empleados hablan del turno", nunca "4 de cada 10 hablan del turno". El
título de una slide de contenido va a la escala chica del deck (`LAYOUTS.md`, "Type scale"); el
tamaño grande es de la portada y las subportadas.

En una slide con insight, un título que describe la slide le informa al cliente de algo que ya está
viendo. Si abajo hay una tabla de temas, ya sabe que va a leer temas.

> ¿Pagarías por un reporte cuyo título describe de qué es la slide?

**Prueba operativa.** Tapa el cuerpo y lee solo el título. Si con eso ya sabes algo nuevo del
negocio, sirve. Si solo sabes qué vas a ver, es una etiqueta. Y al revés: tapa el título y mira la
slide; si no lo puedes probar con lo que ves, el título sobra o la slide falta.

Los cinco modos de falla de un título de insight, todos de decks reales:

| Falla | Antes | Después |
|---|---|---|
| Nombra el contenido | Once meses de conversación, y el canal donde de verdad vive | La queja más dura llegó en el mes de menos volumen |
| Enumera las columnas | Lo que se mueve con operación, lo que necesita a un tercero y lo que solo se comunica | La posventa va primero porque cambia el recuerdo de todo lo anterior |
| Le habla al equipo | Lo que la gente escribió, sin corregir | El reclamo llega con sucursal, hora y número de pedido |
| Filtra la conversación interna | Los cuatro temas del tablero, y los dos que el año agregó | Servicio en mostrador es el tema más grande y el más crítico a la vez |
| Colon-reveal | Mostrador y consultorio: donde la espera se vuelve trato | En mostrador y consultorio la espera se convierte en trato |

Dos generalizaciones que valen por sí solas:

- **Si el título presume del rigor del entregable, está mal dirigido.** Sin corregir, verificado,
  real, exhaustivo. El rigor se demuestra en la slide de método y en el registro de procedencia, no
  en un titular. Que las citas sean textuales es una regla del kit, no un logro que se anuncia.
- **Ninguna palabra del deck debe requerir haber estado en la conversación previa.** Brief, tablero,
  alcance acordado, lo que pediste, la conversación que tuvimos. Todo eso es vocabulario interno.

**También llevan título descriptivo**, además de las transaccionales: la portada de un estudio,
donde el título es la pregunta de investigación; la slide de brief; y las páginas de referencia
(glosario, método y alcance, índice), que se nombran por lo que son. "Las respuestas" no es una de
ellas: lleva el hallazgo en el título.

**Y una familia entera donde la regla se invierte: los decks internos.** Un status update o una
explicación del producto para el equipo no vende ninguna conclusión. Ahí el título nombra el tema,
llano: "Operación actual", "Brand OS", "Qué falta". Aplicarles esta regla es lo que hace que un
deck interno suene a pitch. Ver `INTERNAL.md`.

### El título no puede afirmar más que el dato, ni menos

Antes de cerrar un título se revisa contra la cifra que lo sostiene. Si la cifra sostiene una
afirmación más grande, se usa la más grande; si sostiene una más chica, se baja el título. Dos
casos reales, uno de cada lado: una portada decía "lo hecho a mano" cuando el corpus sostenía
"textil mexicano", y una slide decía que la conversación ocurre sin la marca cuando la cifra decía
algo más grande e incómodo, que ocurre **sin ninguna marca**, 1,911 de 1,934.

**Cada título con un cuantificador lleva su `assert`.** "Más que", "la mitad", "ninguna", "casi
nunca": junto a la slide que lo usa va la condición que lo hace verdadero, y el build se detiene si
deja de serlo. En un caso, un título decía que "ninguna mención" criticaba a las accesibles por su
precio; el assert encontró 1 de 33 y paró el build. Era sobre otra marca, pero el título bajó a
"casi nunca", que es lo que sostiene la cifra. En otro, dos títulos dejaron de ser ciertos al
recodificar, y el build lo dijo.

**Al pasar de conteos a porcentajes, los asserts se corren otra vez.** Un título cierto en conteos
puede ser falso dentro de cada red: en un caso, "en esta red es orgullo" se sostenía en menciones y
dejaba de sostenerse en el porcentaje de cada red, porque en conteos lo que pesaba era el tamaño de
la red.

**Las tres frases pasan el assert antes de pedir el sí, no al construir.** Que el usuario ya las
haya aprobado no las exime. En un caso, los asserts atraparon tres afirmaciones de frases ya
aprobadas: un grupo puntero cuyos rangos no se tocaban todos, una "mitad" que eran dos tercios y un
"cinco veces" que era menos. **Antes de llamar "grupo puntero" a varias marcas, o de ordenarlas en
un ranking, se comprueba par por par** que sus rangos se traslapan (son grupo) o no se traslapan
(una va delante de otra). Un grupo donde dos de sus marcas no se tocan no es un grupo.

**Todo mes nombrado en un título lleva su año.** "Diciembre" en un estudio que cubre dos temporadas
no dice cuál; "diciembre de 2025" sí.

**Y los dos puntos se revisan en el build.** Un assert falla si un título trae dos puntos a media
frase, igual que con el em dash: un primer corte llegó con doce.

**El vocabulario de proceso no sale de la slide de método.** "Codificado", "ponderado", "base",
"coded", "weighted": nada de eso va en títulos, cuerpos ni notas de las slides del cuerpo, y la
muestra no va ni en el método. Donde un conteo necesita su límite, va en el pie, en palabras llanas,
y el pie puede decir "direccional" (`METHODOLOGY.md` §4.5).

### La categoría se nombra como la nombra la gente

El nombre de la categoría en el título sale del vocabulario local del desk research
(`DATA.md` §2), no del brief ni del catálogo del cliente. "Herramienta para el cabello" es como la
llama la industria; en México la gente dice secadora, plancha, cepillo secador. Se nombran los
objetos, o la palabra que la gente sí usa.

### La cifra no se pega al nombre del motivo

Un trigger es un motivo y un motivo agrupa muchas menciones. **"187 triggers psicológicos" está
prohibido**, porque afirma que existen 187 motivos distintos. Se escribe "187 menciones con señal
de trigger psicológico", que cabe igual en la slide y es lo que el pipeline realmente contó. Vale
para las seis metodologías: lo que se cuenta son menciones que llevan la señal, no motivos.

### La contraportada se titula por lo que es

La regla de títulos aplica al cuerpo del deck. Las páginas de referencia llevan título literal:
Glosario. Método y alcance. Alcance y límites. Índice. Una frase donde va un nombre se lee como
relleno. "Las respuestas" se titula con el hallazgo, no con su nombre.

## 2.6 Vocabulario del método, una sola vez y completo

El deck no alterna entre empuje, freno, trigger y barrier según la slide: para el cliente eso son
cuatro palabras para dos conceptos. Se elige un par y se sostiene.

**Los términos del método van en inglés, y en español se acompañan de un verbo que se elige por
estudio.** En inglés no hace falta nada: trigger significa trigger. En español nadie usa "trigger"
para describir algo, así que el término técnico va entre paréntesis detrás de un verbo que dice lo
que hace **en la pregunta de este estudio**. No hay traducción fija porque no hay equivalente
semántico, hay un verbo que se personaliza:

| Lo que pregunta el estudio | Par en español |
|---|---|
| Qué motiva y qué desmotiva, en general | Motiva (trigger) · Desmotiva (barrier) |
| Por qué compran o por qué no compran | Empuja (trigger) · Detiene (barrier) |

Si ninguno de los dos pares encaja con la pregunta, se elige otro verbo con el mismo criterio: que
el cliente entienda qué hace el motivo sin conocer el marco. El par se decide al cerrar el
alcance, se enseña en la etiqueta del mapa, y de ahí en adelante el deck usa ese par y nada más.

Donde las dos cifras aparezcan juntas, el trigger va en teal y el barrier en coral, siempre, con su
etiqueta escrita. Un "187 / 0" en un solo color no dice cuál es cuál.

**Las acotaciones tampoco llevan jerga de quien armó el corpus.** "Misma regla y mismo periodo" lo
entiende quien construyó el corpus. Se escribe "las dos columnas se midieron con el mismo criterio
y el mismo periodo".

## 2.7 Las citas

**Toda frase entre comillas se comprueba contra su fuente, con herramienta.** `builders/check-quotes.py
index.html --source <corpus> [--source <anuncios, búsquedas, respuestas de asistentes>]` falla si una
frase entre "…", “…” o «…» no está literal en ninguna fuente, o si una card de verbatim sale sin liga o
sin fecha. Una cita recortada con "…" se revisa por tramos. En un caso atrapó tres paráfrasis en tablas
y notas, una cifra tecleada en el glosario, dos textos de anuncio recortados y una pregunta
parafraseada. Un término entre comillas que no es cita (el nombre de una búsqueda) va en `--allow`.

**La cubeta sirve para buscar la cita, nunca para elegirla.** Un par de etiquetas como
`trigger|cultural` contiene lenguaje normativo y lenguaje de orgullo a la vez, así que tomar las
dos primeras de la cubeta mete citas críticas debajo de un título sobre el orgullo. La cubeta
estaba bien clasificada y la selección mal. **Se elige a mano y se revisa contra el título de la
slide**, no contra la etiqueta.

**Las ligas pegadas dentro del texto se limpian.** Una cita de redes suele traer una URL adentro;
mostrarla hace ver el verbatim como un volcado de base de datos. Se limpia del texto que se muestra
y la liga de la publicación va donde le toca, en la ficha, con plataforma y fecha.

**La limpieza quita ligas y handles, nunca palabras.** Una regla que borraba la primera palabra si
venía en mayúscula convirtió "No le da vergüenza" en "le da vergüenza": invirtió la cita. Si una
regla de limpieza toca palabras, se revisa contra las negaciones antes de correrla, y la cita
final se compara contra el original.

**Deck en inglés con citas en español.** La cita se muestra en su idioma original, porque es la
evidencia y no se toca. Debajo va una lectura en inglés, más chica y en gris, y la ficha queda
igual. Traducir la cita y poner el original abajo invierte cuál es el dato y cuál es el apoyo.

**Los términos locales van con su glosa corta**, en el idioma del deck, cada vez que aparecen en un
título o una etiqueta: `zoeira (banter: mocking the rival)`, `secar (rooting against the rival)`.
Y cuando el estudio escucha en un idioma que el cliente no habla, la portada lleva un dato de censo de
ese idioma en el mercado que justifica por qué se escuchó así.
El término se queda, porque es como la gente habla; la glosa evita que el lector se pierda.

**El fragmento de una cita es literal.** Se quitan las @menciones del inicio y las ligas, y nada
más. Un emoji dentro de la cita se queda: la regla de sin emojis es para nuestro copy. Si se recorta, el recorte tiene que existir tal cual en el original: quien arma el deck lo
comprueba con algo como `assert fragmento in texto_original`, no a ojo.

**Solo una cita verificada va entre comillas.** Una hipótesis, una paráfrasis o el nombre de un tema
no llevan comillas aunque suenen a la gente: las comillas le dicen al lector que alguien lo escribió
así.

**La etiqueta de una cita dice quién habla.** Un usuario que cuenta lo que una marca le respondió es
la historia de ese usuario, y se etiqueta así. "La marca dice" o "la marca responde" va solo en lo
que la marca publicó con su propia cuenta.

**En inglés tampoco se dice "read".** "Read" y "lectura" no se entienden ni como sustantivo ni
como título de sección. Para el método: "how it was measured", "qualitative".

**Lo que la conversación no puede medir se nombra como pregunta a validar**, nunca como encargo a
alguien: "research questions to validate", no "for the survey team" ni el nombre del proveedor.
Junto a cada pregunta va **lo que Noisia mediría en la siguiente fase**, y la slide cierra con una
invitación suave a hacerlo. Mandar la pregunta a la encuesta de otro le regala la siguiente fase.

### Sin dramatizar

El título dice el hallazgo con su cifra, no lo narra. "En enero la ciudad se volteó contra quien
la gobierna" suena a respuesta a una pregunta que nadie hizo; "La queja subió 31 puntos en enero
y no ha bajado desde entonces" dice lo mismo y se puede discutir.

**Opina la gente, no el lugar.** "La ciudad" o "la capital" como sujeto de una opinión es una
metonimia que no se entiende en una slide: se escribe "los ciudadanos", "los usuarios", "quienes
comentan".

**El entregable se nombra por su familia.** Este estudio, este reporte. No "esta lectura", no "este
diagnóstico": son las palabras que más se corrigieron a mano en la revisión final.

**El eyebrow lleva el signo de la slide.** Coral en una slide cuyo hallazgo es negativo, verde en
una positiva, teal cuando es neutra o estructural (`.eb.neg`, `.eb.pos`). Un deck con todos los
eyebrows en teal le quita al lector la pista de hacia dónde va cada lámina.

### La pregunta de investigación es el título más caro del deck

Va en la portada, se repite en el cierre, y es lo primero que el cliente lee en voz alta. Se
escribe en el español de su mercado y **se lee en voz alta con alguien de ese mercado antes de
cerrarla**. Un caso real: "¿Dónde se rompe la visita?" se rechazó porque "se rompe" no se dice así
en México. Quedó "¿En qué momento de la visita perdemos al cliente?", que además habla el idioma de
quien recibe el deck.

## 2.8 Anatomía de un insight: hook arriba, rigor abajo

El insight que mejor funcionó en una presentación en vivo fue uno que el presentador **dijo** mejor
de lo que el deck lo **escribía**: la frase de los fans como etiqueta, el paso de la conducta al
significado (burlarse era pertenecer), un contraste con otros mercados y una puerta para la marca.
El cliente lo confirmó después: "no queremos reportes grandes, queremos hooks". El estratega casi
nunca cita porcentajes, pero necesita saber que hay solidez detrás.

Cuatro capas y una puerta:

1. **Hook.** La frase textual de la gente, entre comillas, en su idioma si hace falta.
2. **Verdad humana.** Qué significa sobre ellos, en una línea.
3. **Tensión.** Lo que la hace no obvia: "parece hostilidad, funciona como pertenencia".
4. **Solidez, en chico.** El número y la frecuencia de la frase, para el estratega, no para el creativo.
5. **Puerta.** El territorio que abre para la marca, sin ejecución.

Los hooks se buscan a propósito: frases de autodefinición ("it's a … thing", "solo en…", "eso es
muy de aquí"), contando cuántas veces se repiten. Así salió el mejor de un estudio.

Un hook pasa cuatro filtros: la frase es de ellos; se repite y se contó, no basta un post; habla de
identidad y no solo de conducta; y sería falsa en otro mercado.

El puente personal del presentador ("en mi país decimos lo mismo") no va escrito, porque es contexto.
Se reemplaza por **un puente entre mercados**: "como la zoeira en Brasil, pero vivida como carácter
nacional".

Queda por decidir, caso por caso, si el insight va como portada de cada tema o en el título de la
slide de datos, y si son tres o cinco por mercado.

## 2.9 Lo obvio no es hallazgo

Un deck puede pasar todas las reglas de este archivo y aun así sentirse tonto. Pasó con un estudio
impecable en método (gates, doble codificación, κ de 0.85, citas verificadas) que, terminado,
se sintió sonso. Tres causas, y cada una tiene su prueba:

**1. La prueba de lo obvio.** Por cada titular: ¿el cliente pudo haberlo escrito antes del
estudio? Si sí, es contexto. Va en una línea, dentro de otra slide, y el espacio se lo gana el
ángulo que no sabía. En el caso, "el freno es trabajo infantil y casi siempre nombra a la marca más
grande" lo sabía cualquiera que lee noticias. Lo que nadie sabía estaba en las slides 10 y 11: la
reputación de un cultivo vecino contagia a todo el portafolio de la marca (24 menciones de la
empresa por cada una de sus marcas del producto), y cada claim que empuja ya tiene su
contraargumento circulando, casi siempre más fuerte (29 contra 62). Esa era la portada.

**2. Lo no obvio va primero.** La secuencia canónica es un orden por defecto, no una obligación.
El hallazgo que el cliente va a repetir abre el deck, justo después del marco, aunque en la
secuencia le tocara la slide 11. Ver `LAYOUTS.md`, "Before the sequence".

**3. Cuando la respuesta es "casi nada", esa es la respuesta.** Si el tema pesa menos de 5 de cada
10,000 menciones de la marca, eso se dice en la portada o en la primera slide de datos, con todas
sus letras, y el deck se construye alrededor: qué hace que un tema tan chico pese cuando aparece,
y quién lo trae. Lo que no se hace es repartir 120 menciones con señal de trigger en seis temas y
seguir así trece slides de porcentajes, que es como se ve un deck que no sabe qué encontró. Con una base chica el deck se
acorta, se apoya en lectura y en citas, y cada porcentaje lleva su base a la vista.

**Y la respuesta cabe en una frase.** La slide oscura dice la respuesta en una oración que el
cliente pueda repetir en su siguiente junta, y la apuesta en la `.note`. Las salvedades ("es
direccional", "no son ventas", "intención, no compra") viven en la slide de método, una vez. Un
párrafo con tres salvedades en la slide de la respuesta se lee como que el estudio no se atreve.

## 2.5 Números ante el cliente

Conteos crudos y participación no son intercambiables. Ante cliente final, C-level, freebie o
muestra se escribe participación sobre la conversación depurada. Ante una agencia o un partner que
ya trabaja el marco, conteos y participación, siempre con el denominador visible. En la slide de
método el volumen total sí se dice, porque ahí se está explicando el alcance. Etiquetas que se
traslapan nunca se suman. El criterio completo está en `CANON.md`, sección 5.3.

**Los números se escriben como en el mercado del cliente.** En Chile y el resto del Cono Sur, coma
decimal y punto de miles: 0,29 y 1.224. En México, al revés. Se decide al empezar el deck y no se
mezcla. Y **la pregunta “¿de dónde sale ese porcentaje?” se responde antes de que la hagan**: una
línea de “cómo leer los porcentajes” en la slide de método, en palabras: sobre qué conversación se
leyó y qué se dejó fuera, sin la cifra de la muestra (`DATA.md` §25).

**Total contra muestra: el porcentaje grande, la base en palabras, el tamaño en el total.** En la
slide el porcentaje va grande y su base va chica debajo, en palabras ("de la conversación de personas
sobre la categoría"), nunca como "n de N voces". El tamaño del tema se ancla en la conversación total
recolectada (la portada, el panorama), nunca en lo analizado (`DATA.md` §25). Con menos de 20 casos va el
conteo y una lectura cualitativa, no un porcentaje (`DATA.md` §25).

## 3. Tono Noisia para press
- Simple sobre sofisticado. Si una slide necesita explicación, falló.
- Una idea por slide. El título dice la idea; el cuerpo la prueba.
- Cero gráficos/decoración que no aporten (regla F2 del KB).
- Frases que un C-level entiende en 5 segundos.

## Checklist antes de exportar
- [ ] Ninguna `{{…}}`, comentario, ni texto de propósito/navegación en las slides.
- [ ] Header derecho = `noisia.ai`. Sin emojis.
- [ ] Anglicismos técnicos intactos (Dashboard, insight, brief…), nada sobre-traducido.
- [ ] Sin muletillas de IA ni significancia inflada; frases de largo variado.
- [ ] Cada título se escribió después de su slide y se prueba mirándola: descriptivo si la slide es transaccional, el hallazgo si trae insight.
- [ ] Voz de reporte: una cláusula, sin antítesis ni remate, y cada cifra con su sujeto dentro.
- [ ] Cada título se contrastó contra la cifra que lo sostiene, ni más grande ni más chica.
- [ ] Ninguna cifra está pegada al nombre de un motivo: son menciones con señal, no motivos.
- [ ] Un solo par de términos del método en todo el deck, con su color por lado.
- [ ] Ninguna cita se eligió por cubeta, y ninguna trae una liga dentro del texto.
- [ ] Ningún título tiene dos puntos a media frase. Es el patrón que más se escapa.
- [ ] Ningún título repite los encabezados de las columnas ni presume del método.
- [ ] Ninguna palabra necesita haber estado en la conversación interna para entenderse.
- [ ] Ninguna slide ni nota describe la mecánica de lectura (muestra, lectura manual, posts leídos, búsquedas).
- [ ] `grep -c '—' index.html` da `0`.
- [ ] Donde hay dato, el footer izquierdo es su acotación en una línea; la línea de marca solo donde no hay referencia. Footer derecho `NN / TOTAL`.
- [ ] Ninguna slide ni nota trae la cifra de analizadas, la muestra ni su tamaño (`leak-check.py`).
- [ ] Una sola convención de header derecho en todo el deck.
- [ ] Los números respetan la regla de audiencia y declaran su denominador.
- [ ] Lo leí como cliente: cada palabra es para él.
