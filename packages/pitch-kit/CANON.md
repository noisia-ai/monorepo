# Canon Noisia · el contrato del sistema de entregables

> Este es el punto de entrada. Si vas a construir un reporte, un estudio, una muestra, una
> propuesta o una presentación de producto, empieza aquí y sigue los punteros. Ningún documento
> de este kit repite lo que dice otro: cada uno manda sobre su capa y los demás lo citan.

## 1. Qué reemplaza este canon

Antes de esto, el método vivía en cinco documentos sueltos que se pisaban entre ellos, cada uno
con su copia parcial de las mismas reglas. Todos quedan absorbidos aquí:

| Documento original | Dónde vivía | Qué aportaba | Dónde vive ahora |
|---|---|---|---|
| Handoff de estudio genérico | carpeta de descargas | Prompt de arranque de un Estudio T&B | `PROMPTS.md` |
| Handoff de estudio político | carpeta de descargas | El mismo prompt con vocabulario político | `PROMPTS.md`, como registro del sujeto |
| Handoff de procesamiento de menciones | carpeta de un estudio | El pipeline de datos completo, gates y contratos de salida | `DATA.md` |
| Handoff maestro de propuestas | carpeta de propuestas | La familia propuesta, que no existía en el kit | `PROPOSALS.md` |
| Spec de producto Study to Deck | repo de website | La versión productizada del mismo pipeline | Sigue en su repo. Este canon es su contrato de contenido |
| `LEARNINGS.md` | otra rama del kit, sin mergear | Reglas de campo de decks reales: posicionamiento, terminología política MX, forma del pricing, bugs de render | Se trajo al kit. Sigue vivo como registro, y lo que endureció en regla ya está en el rulebook que le toca |
| Feedback de un caso de reporte y estudio bilingüe | carpeta local del caso | La regla de títulos, el estilo definitivo de charts, el gate de texto propio, siete huecos de datos y cuatro de engine | Repartido entre `COPY_RULES.md`, `CHARTS.md`, `DATA.md`, `LAYOUTS.md` y el engine |

Regla de higiene: **un handoff nuevo no se escribe.** Si aprendiste algo reutilizable, entra al
rulebook que le toca y se cita desde aquí. Un documento suelto más es deuda, no memoria.

**Quién lo mete.** Una sesión que arma un deck no edita el kit: escribe lo que aprendió en
`CAMBIOS_PROPUESTOS_AL_PITCH_KIT.md` dentro de la carpeta del caso, desde `templates/`, y una sola
sesión lo verifica contra el repo y lo integra. Dos sesiones escribiendo el mismo rulebook se
pisan sin aviso. El protocolo completo está en `AGENTS.md`.

## 2. Jerarquía de fuentes

Hay tres autoridades y no se pisan.

**`packages/kb/` manda sobre el contenido**: qué es Noisia, cómo se posiciona, cómo se ejecuta cada
metodología, la lógica de pricing sin montos, y **el catálogo de productos**, que vive en
`02-services/product-model.md` porque el producto y el pitch tienen que decir lo mismo.

**La KB comercial manda sobre la venta, y vive fuera de este repo**, en Drive. Ahí están las fichas
completas de cada producto, qué recibe el cliente cada periodo, qué no incluye, los montos reales,
el guion de venta y las notas de cliente. Esa frontera es deliberada y está declarada en
`packages/kb/README.md`: **el repo es público, así que nombre de cliente, monto real o estrategia
comercial no pasan por aquí.** Si una propuesta necesita el detalle de una ficha, se pide, no se
inventa y no se copia al repo.

**Este kit manda sobre el entregable**: qué familia es, cómo se estructura, cómo se escribe y cómo
se construye. Si un documento de aquí contradice a la KB en materia de producto, gana la KB y hay
que corregir aquí.

Dentro del kit, cuando dos documentos se contradigan gana el de arriba:

1. La instrucción vigente del usuario y el brief confirmado con el cliente.
2. `packages/kb/` para todo lo comercial y de producto.
3. Este canon.
4. Los rulebooks: `LAYOUTS.md`, `COPY_RULES.md`, `ICONS.md`, `METHODOLOGY.md`, `DATA.md`, `commercial/COMMERCIAL.md`.
5. `slides/recipes.json` y `slides/catalog.json`.
6. El engine (`engine/`) y los assets (`assets/`).
7. Los decks ya entregados, como referencia de acabado.

Un deck entregado enseña forma, densidad y ritmo. **No manda sobre una regla** y no autoriza
reusar contenido de otro cliente.

## 3. Las familias de entregable

Antes de la tabla, la distinción que evita el malentendido más caro: **lo que Noisia vende son
Reportes y Estudios.** El catálogo comercial, R1 a R3 y E1 a E5, vive en
`packages/kb/02-services/product-model.md` y manda sobre cualquier cosa que se escriba aquí.

Las familias de abajo son **artefactos, no productos**. Una muestra es una pieza comercial
recortada de un estudio, no algo que se cotiza aparte. Un deck comercial (opener, overview,
oferta, propuesta o one-pager) es cómo se explica Noisia y se acuerda el trabajo antes de que
exista. Ninguno se vende por sí solo, y ninguno se presenta al cliente como si fuera una línea de
servicio.

Dos cosas más que la KB declara y que aquí no se reabren. **Data existe como línea, pero está
marcada como exploratoria y sin precio**, así que no se pitchea como si estuviera lista ni aparece
como tercera columna en una slide. Se menciona como capacidad solo cuando el brief la pide y
Noisia confirma que puede entregarla. **Cuando una entrega de datos ya se vendió**, la familia Data
de abajo dice cómo se entrega: `DATA_DELIVERY.md` y, para feeds continuos, `CONNECTORS.md`. Y **Foundation, Intelligence y Strategy son calibración
interna de profundidad**, nunca la historia comercial: no van en una slide. La escalera visible es
workshop, reporte, estudio y estudios recurrentes.

Dicho eso, no son seis plantillas. Son seis preguntas distintas, y confundirlas es el otro error
caro.

| Familia | Pregunta que responde | Arranca de | Largo típico | Secuencia canónica |
|---|---|---|---|---|
| **Reporte** | Qué está pasando y qué cambió contra el periodo anterior | Un tablero y un periodo | 9 a 10 slides | `LAYOUTS.md` |
| **Estudio** | Por qué la gente se acerca o se aleja, y dónde se puede actuar | Una pregunta de investigación | Pagado: 25 a 40 slides, multipregunta. Freebie o base chica: 15 a 20, con la capa "todo a la vez" como piso | `LAYOUTS.md` |
| **Muestra** | Qué tan buena es la lectura de Noisia, con alcance recortado | Una pregunta corta y un corpus acotado | 12 a 16 slides, con la capa "todo a la vez" | `LAYOUTS.md`, variante de Estudio |
| **Comercial** | Qué es Noisia para este cliente, qué proponemos, qué cuesta y qué no incluye | Un lead o un workshop | 1 a 11 slides | `commercial/COMMERCIAL.md` |
| **Interno** | Qué existe, cómo funciona y qué falta | Una necesidad del equipo | Las que haga falta | `INTERNAL.md` |
| **Docente** | Cómo se hace: una clase o un taller sobre el oficio | Un temario y su grupo | Las que pida la clase | Abajo, "Docente no es estudio" |
| **Data** | Los datos mismos, en el formato que el cliente o el socio ingiere | Un archivo de referencia del cliente, o el template de importación del socio | No es un deck: archivos, mapeo, LEEME, manifiesto y mail técnico; o un feed continuo | `DATA_DELIVERY.md`, `CONNECTORS.md` |

Dos fronteras que no se cruzan:

- **Reporte no es Estudio.** El reporte parte del dato y describe el periodo. El estudio parte de
  una pregunta y responde por qué. Un reporte con una tesis inventada es un estudio mal hecho.
- **Propuesta no adelanta hallazgos.** Puede enseñar la forma de la entrega y el nivel de
  evidencia. No puede decir qué va a encontrar. Ver `commercial/COMMERCIAL.md` §11.
- **Comercial no es HTML.** Reporte, estudio, muestra e interno salen del engine HTML. La familia
  comercial sale en PPTX nativo, porque el equipo comercial la edita en Google Slides, y el PDF se
  exporta de ese PPTX. Comparte tokens, fuente, iconos y fondos con el engine; no comparte el
  render.
- **Data no es estudio.** Una entrega de datos no lleva hallazgos ni lectura humana, salvo que se
  cobre, y su contrato se negocia al principio: el formato que el sistema del cliente ingiere. Lo
  que sale nunca nombra al proveedor de la escucha, ni por sus campos ni por sus ids.
- **Interno no es cliente.** Las demás familias se escriben para alguien de fuera; esta, para
  el equipo. Varias de las reglas más fuertes del kit, el título que afirma el hallazgo, la portada
  con ilustración y el cuestionario del prompt de arranque, en un deck interno son justo lo que no
  se hace. `INTERNAL.md` dice cuáles cambian y cuáles se quedan.
- **Docente no es estudio.** El título es descriptivo y corto, porque orienta al expositor y al
  grupo. Los logos de herramientas se permiten en contexto académico, y solo ahí. En todo lo que se
  reparte, los clientes van anonimizados por categoría ("una marca de pan empacado"). El PPTX es
  siempre editable, nunca una imagen por slide, y cada ejercicio lleva un ejemplo resuelto.

Cada familia **se delimita a sí misma en sus glosarios**, con el vocabulario del cliente y no con
el nuestro. Ahí se declara qué se midió, contra qué se compara y hasta dónde llega la lectura. No
es anexo decorativo, es el contrato de alcance del entregable, y es lo que permite que dos decks
de meses distintos sigan siendo comparables. Los bloques exactos de cada familia están en
`LAYOUTS.md`.

## 4. Mapa de lectura

Lee solo lo que tu entregable necesita:

| Capa | Archivo | Manda sobre |
|---|---|---|
| Contrato del sistema | `CANON.md` | Familias, jerarquía, dónde vive cada cosa, definition of done |
| Estructura | `LAYOUTS.md` | Secuencia de slides, qué componente usa cada una, portada y slide de método |
| Palabras | `COPY_RULES.md` | Cada palabra que se ve en una slide |
| Glifos | `ICONS.md` | Iconos, logos de plataforma, assets y texturas |
| Gráficas | `CHARTS.md` | Barras, líneas, ejes, color por plataforma y la regla de sin gradientes |
| Criterio | `METHODOLOGY.md` | Qué se puede afirmar y con qué fuerza |
| Ejecución de datos | `DATA.md` | Inventario, ETL, gates de calidad, contratos de salida |
| Varias marcas | `MULTIBRAND.md` | Estudios de industria y multimarca: los tres tipos, queries, comparación, forma y quién es el cliente |
| Notificaciones | `NOTIFICATIONS.md` | Los correos automáticos del Data API: los cuatro tipos, el sistema visual, las reglas |
| Comercial | `commercial/COMMERCIAL.md` | Openers, overview, oferta, propuesta y one-pager; entrevista, copy y precios en XXX. §15: outbound SDR, conciliación Drive–Instantly, HTML/firma, QA y prompt para agentes |
| Interno | `INTERNAL.md` | Decks para el equipo: status, operación, producto y su estado |
| Arranque | `PROMPTS.md` | El prompt con el que empieza cualquier corrida |
| Campo | `LEARNINGS.md` | Lo que enseñó un deck real antes de volverse regla |
| Registro | `templates/` | Procedencia, changelog y guion por slide |
| Contenido y catálogo | `packages/kb/` | Qué es Noisia, las metodologías, el catálogo de productos, pricing sin montos |
| Venta y fichas completas | KB comercial, en Drive | Qué recibe el cliente, qué no incluye, montos, guion. Fuera del repo a propósito |

## 5. Reglas duras transversales

Estas se verificaron contra los decks entregados. Donde el kit y la práctica no coincidían, aquí
queda la decisión.

### 5.1 El engine no se forkea

`noisia-tokens.css`, `deck.css`, `deck-components.css` y `deck-stage.js` se copian tal cual desde
`engine/`. Se verificó: en los decks entregados estos archivos son idénticos byte a byte. Esa
disciplina se mantiene.

Lo que sí se rompió: **casi ningún deck enlaza `deck-components.css`** y en su lugar carga entre
70 y 145 líneas de `<style>` inline que duplican exactamente ese archivo. A partir de aquí:

- Se enlazan los cuatro archivos del engine, en este orden: tokens, deck, components.
- El bloque `<style>` del deck queda solo para lo específico de ese deck, y no redefine una clase
  que ya exista en `deck-components.css`.
- Si una clase de tu bloque inline aparece en un segundo deck, deja de ser específica. Súbela al
  engine con el ciclo de contribución de `AGENTS.md`.
- **Esta regla no significa "no construyas gráficas".** Series por marca o por canal, mapas de calor,
  barras con logo, galerías con alcance, tablas de palabras por intención y calendarios con
  momentos se esperan en un estudio pagado, y se construyen en el builder del caso con las reglas de
  `CHARTS.md` mientras no estén en el engine. Un caso leyó esta regla como prohibición, se quedó en
  `.barh`, `.kpi` y `.vq`, y su primer corte se rechazó por escueto.

### 5.2 Copy

- **Cero em dash.** No es una preferencia estilística, es una huella de IA que el lector detecta.
  Se verifica antes de entregar, incluido el `<title>`:
  `grep -c '—' index.html` tiene que dar `0`.
- **Footer izquierdo:** donde la slide tiene dato, es la acotación de dónde sale
  (`.slide-footer.with-note` con su `.fnote`, `LAYOUTS.md`): una línea, la base en palabras, nunca el
  método ni un conteo. `noisia · social intelligence architects`, exactamente así, va solo donde no
  hay referencia que dar: portada, subportadas, cierre, y en lo comercial casi todas las slides
  (la que muestra una cifra con fuente lleva la fuente, `commercial/COMMERCIAL.md` §1).
- **Firma:** los fundadores firman por omisión.
- **Header derecho:** la marca `noisia.ai`, o una etiqueta corta de sección, o el mercado y el
  año. Nunca el propósito de la slide ni la misma frase del eyebrow o del título. Una sola
  convención por deck, elegida en la portada y sostenida hasta el cierre.
- El resto vive en `COPY_RULES.md` y no se repite aquí.

### 5.3 Números ante el cliente

Los conteos crudos y los porcentajes no son intercambiables, y la elección depende de la audiencia:

| Audiencia | Qué se muestra |
|---|---|
| Cliente final, C-level, freebie o muestra | Participación sobre la conversación depurada. Nada de conteos crudos de menciones del archivo |
| Estudio pagado, en su panorama y sus drill-downs | La conversación recolectada en conteos con sus cortes (por mes, por canal, el pico) y las lecturas en participación. Lo que sale de la base analizada va en proporción, nunca como conteo ni como n (`DATA.md` §25), y lo no validado va como direccional. Un primer corte que quitó la serie y el pico por "client safe" se rechazó |
| Agencia, partner o equipo que ya trabaja el marco | Conteos y participación, con el denominador visible |
| Slide de método y anexo, en cualquier audiencia | El volumen total sí se dice, porque ahí se está explicando el alcance |

Nunca se suman etiquetas que se traslapan, y todo conteo declara su denominador. El criterio
completo está en `METHODOLOGY.md`, la ejecución en `DATA.md`.

### 5.4 Assets

Un solo archivo por asset, con un solo nombre. Se encontraron tres nombres distintos para el mismo
mapa y tres para la misma ilustración de portada, todos idénticos byte a byte. Los nombres
canónicos son:

- `assets/tb-map.png`, el diagrama de anillos concéntricos.
- `assets/cover-illustration.png`, la ilustración de portada.
- `assets/logo_norm.svg`, el logotipo.

El mapa se usa tal como viene, con su anillo interior en inglés, en cualquier idioma de deck. No
se le pone nada encima. Ver `ICONS.md`.

### 5.5 Lo que el motor no imprime

El render a PDF es Chrome headless, y hay propiedades que **rasteriza como rectángulos grises** en
lugar de resolverlas. En pantalla se ven bien y en el entregable rompen la slide.

No se usan en nada que tenga que imprimirse: `mask-image`, `filter`, `backdrop-filter` ni
`box-shadow`. El engine ya las neutraliza en `@media print` para sus componentes, pero una clase
propia del deck queda fuera de esa red. **Si hace falta suavizar un borde o difuminar un recorte,
se resuelve en el asset**, igual que el grano. Es la misma lección, ahora con nombre de propiedad.

Y se comprueba en el PDF, no en el screenshot: el artefacto solo aparece al imprimir.

### 5.6 Verbatims

Reales, con liga al post, plataforma y fecha visibles. Sin corregir ortografía ni tono. Si no se
puede verificar en su fuente, no entra. Sin excepción y en cualquier familia.

### 5.7 El estudio se cobra por su corpus

El tamaño de la conversación es lo que se vende, así que todo deck de estudio para cliente lleva
**la conversación total arriba, con su etiqueta literal**, y sus lecturas en proporciones con la base
dicha en palabras. No lleva embudo de conteos, ni la cifra de menciones analizadas aunque vaya con
su etiqueta, ni la muestra ni su tamaño, en ninguna slide ni nota (`DATA.md` §25, decidido el 29 nov
y endurecido el 7 dic 2026). La primera búsqueda es la de la categoría completa (`DATA.md` §2.6), y
un mercado chico se lee con todas las fuentes desde el plan (`DATA.md` §2.8). Lo que nunca se muestra es la mecánica de lectura: ni "muestra aleatoria",
ni "leídos uno por uno", ni "codificado a mano", ni cuántos posts se leyeron por tema, ni cuántas
búsquedas se corrieron. Un deck que dijo "4 posts leídos" en un tema invitó a que se lo cobraran de
vuelta. Esa mecánica vive en el changelog del caso, y el revisor de cifras de `leak-check.py` la
busca: las palabras de muestra y de análisis junto a un conteo, y con `--collected` los conteos muy
por debajo del total.

Los límites propios no se mueven por eso: no se afirma lectura manual de todo y no se inventa una
distribución. Si un mercado es chico, se lee completo, y entonces cada porcentaje es real.

### 5.8 Co-branding y marca blanca

Dos modos, y en los dos el cliente final confidencial se trata como un actor más: va en el
`names.txt` del caso y pasa `leak-check.py`.

- **Co-branding (Partner × noisia).** El lockup va en el header de cada slide, con los dos logos
  igualados por área de tinta, no por alto: `snippets.lockup()` da al del partner
  `h = 26 px × √(aspecto de noisia / aspecto del partner)`, acotado entre 0,6 y 1,6 × 26 px, con el
  aspecto medido sobre la tinta (`snippets.ink_aspect`: el viewBox del SVG recortado, o el recuadro
  de los píxeles con tinta de un PNG). En una slide oscura los dos logos van en blanco. El logo del
  partner va en la portada. El pie dice "Partner × noisia" (`snippets.footer_brand`). Todo lo demás
  es Noisia.
- **Marca blanca.** Cambian el logo, el pie y el tono de color de los fondos, y nada más: se quedan
  las plantillas, las portadas, la escala, los componentes y la forma del kit. Es un cambio de
  tokens: el logo del header (`logo_norm.svg` por el del cliente, con el alto de `logo_height`), la
  línea del pie y el tono, que son `--blob-cyan` y `--blob-red` en los tokens del deck más
  `gen-backgrounds.py --tone "#principal,#contrapeso"` para los fondos. El método va con su nombre
  genérico y la siguiente fase no dice "con Noisia".

## 6. Ciclo de vida de un entregable

```text
brief y alcance  →  desk research  →  datos (DATA.md)  →  hallazgos y verbatims
      →  deck (LAYOUTS + COPY + ICONS)  →  render slide por slide  →  PDF
      →  procedencia y changelog  →  PDF a Drive, en Leads/<Cliente>
```

**Al terminar, el PDF vigente sube a la carpeta del cliente en Drive**, `Leads/<Cliente>`, con el sí
del usuario: subir es una de las tres paradas (abajo, "De inicio a fin"). Si hay más
de una carpeta con ese nombre, se pregunta cuál; si no hay ninguna, se pregunta antes de crearla. Se
sube con su nombre versionado y la liga se anota en `VERSIONS.md`. El conector de Drive manda el
archivo dentro de la llamada, en base64, que crece un tercio: el payload no pasa de 10 MB, así que por
el conector el tope práctico es un PDF de unos 7 MB (uno de 8.5 MB falló y aligerado a 3.8 MB subió).
Por el navegador acepta hasta 10 MB. Se aligera siempre antes de subir, así que un PDF más pesado primero se aligera recomprimiendo solo sus imágenes **opacas**
(las que tienen transparencia, PNG o con máscara, se saltan: recomprimirlas convirtió el mapa T&B en
un rectángulo negro) y guardando con `garbage=4, deflate=True` en PyMuPDF, que llevó un PDF de
17.8 MB a 8.3 MB sin tocar nada, y
revisándolo página por página. `builders/pdf-nav.py` hace eso solo (lo corre `build-pdf.mjs`):
guarda con `garbage=4`, recomprime las opacas solo arriba de 7 MB, nunca por debajo de 1,5 × su
tamaño en la slide, y no toca la portada ni las subportadas. Al final se confirma con el conector que el archivo está y que su
tamaño coincide.

**Un video de más de 10 MB** (un estudio pesa unos 16 MB) no se recomprime: el usuario pidió no
hacerlo. La subida del navegador también topa en 10 MB por archivo, y servirlo desde localhost no
funciona porque Chrome no deja que Drive lea la red local. Lo que funcionó: partir el MP4 en dos piezas
de menos de 10 MB, subir cada una a un `input` creado en la página, unirlas en el navegador
(comprobando el mismo SHA-256) y soltar el archivo en la carpeta con un evento de arrastrar y soltar.
Drive confirmó el tamaño exacto del original.

Advisor antes que constructor. Se cierra el alcance, se corre el ETL una vez sobre lo correcto, y
hasta entonces se abre el HTML. **No se construyen slides antes de que el corpus pase sus gates.**

El render slide por slide no es opcional. Un deck revisado solo en código llega con overflow,
iconos rotos y texto cortado. Hay herramienta para eso, no hace falta hacerlo a mano:
`builders/qa-render.py` renderiza todas las slides, marca las que tienen tinta pegada al borde y
arma hojas de contacto de cuatro para revisarlas en bloque. `builders/qa-layout.py` mide lo que el
render no ve: huecos de más de 80 px en la slide o dentro de un panel, tinta que baja al footer o
sale del marco, y gráficas que ocupan menos del 85% de su `.cslot`; y desde dic 2026 también
imágenes y fondos rotos, solapes, títulos de más de dos líneas (una en una XL), tarjetas hermanas
desalineadas, tamaños fuera de la escala, relleno, íconos más altos que la mayúscula y una misma
etiqueta con dos cifras. Sale con 1 si encuentra algo; un V01 se rechazó por huecos y gráficas
chicas, y su V02 salió con este script en cero. `builders/qa-study.py` corre todas las compuertas
de un estudio en un comando.

**Las cifras no se teclean.** Todo número que aparece en una slide se calcula de la tabla codificada
al momento de construir el deck. En un estudio pagado, una sola fuente de datos alimenta el deck: un
script que produce un JSON con las series por canal, marca, tema y capa por mes, y el builder solo
lee de ahí. Es la plantilla del paquete de análisis de cualquier T&B pagado. El patrón que funcionó en un estudio de tres mercados: un
builder por familia de deck, con un módulo de narrativa que lleva el copy y lee los números de las
tablas, otro que arma el HTML, y la fecha de verificación tomada del reloj del sistema. Los módulos
compartidos entre builders (banderas, logos) generan ids de SVG únicos por uso: dos `clipPath` con el
mismo id en una slide rompen el segundo dibujo. Un número escrito a mano sobrevive al corpus que lo contradice, y
en un deck bilingüe además se desincroniza entre idiomas. Si el corpus cambia, el deck tiene que
cambiar solo.

**Los assets se entregan al tamaño del canvas**, 1920 × 1080, salvo que haya razón para más. Un
fondo al doble de resolución no se ve mejor en el PDF y sí lo engorda: en un caso llevó el
entregable de 8.5 MB a 19 MB sin ganancia visible. La excepción son los fondos de
`builders/gen-backgrounds.py`: se generan a 480 × 270, desenfocados, y el CSS los estira. Ya son
difusos, así que el estiramiento no se nota, y pesan kilobytes. No se reescalan a 1920. El mapa T&B, `assets/tb-map.png`, va a 1600 px con su transparencia
(unos 990 KB): a 2796 px pesaba 3.5 MB y, por el alfa, el aligerado del PDF no lo toca. Bajarlo a
paleta de 256 colores rompe sus degradados.

**Los builders necesitan Pillow.** Si la máquina no lo tiene, se instala (`python3 -m pip install
--user pillow`) antes de tocar nada más. En un caso se portaron los builders a otro lenguaje para
no instalarlo, y la copia ya no seguía al kit. Ojo: `python3 -I`, que se usa para leer datos de
terceros, ignora el site-packages del usuario, así que un Pillow instalado con `--user` deja de
importarse; los builders propios que usan Pillow se corren sin `-I`.

```bash
# una slide, para revisarla a tamaño real
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu \
  --hide-scrollbars --force-device-scale-factor=1 --window-size=1920,1080 \
  --screenshot=out.png "file://$PWD/index.html#3"

# el PDF
node builders/build-pdf.mjs <deck>/index.html <deck>/salida.pdf

# un solo archivo portátil, para quien no tiene el repo
node builders/build-portable.mjs <deck>/index.html <deck>/salida.html
```

**Después de cada cambio se vuelve a renderizar esa slide y se mira, y al final se revisa el PDF
exportado, no el HTML.** `build-pdf.mjs` borra el PDF anterior antes de exportar y compara las
páginas contra las slides del deck: una exportación falló una vez sin error, dejó el PDF viejo en su
lugar y ese fue el que se mandó. Las hojas de contacto finales se arman desde el PDF, no desde el
HTML (en macOS sin poppler, PyMuPDF o un script de PDFKit sirven). `qa-render.py` marca tinta pegada al borde; los huecos, lo que baja al
footer o sale del marco y las gráficas que no llenan su caja los marca `qa-layout.py`, y también el texto
encimado y el título que pasa de dos líneas: uno acortado después del último render salió
entregado en tres líneas encima de una matriz. `check-pdf.py` revisa el PDF contra el HTML: cada
liga viva, cada fondo en su página y la portada a resolución.

**El feedback trae más pedidos de los que enumera.** Antes de responder a una ronda se lee completa
y se listan todos los pedidos, aunque quien la manda diga "son tres".

**De inicio a fin.** Las pausas del flujo (las tres frases, la tabla de densidad, una lista de
títulos, la elección de portada) son avisos en el chat, no paradas: se escriben y se sigue. La
corrida solo se detiene por tres cosas: un gasto fuera del presupuesto aprobado, publicar o subir
algo, o tener que cambiar el entregable que se pidió. Comprimir un PDF para esquivar un límite de
subida es cambiar el entregable: ahí se pregunta.

**Se produce solo lo que se pidió.** El entregable es el estudio completo pedido. La versión
compacta, el resumen, el guion por slide, el PPTX, la copia de revisión y cualquier otro derivado se
hacen solo si el usuario los pide: gastan tokens y no siempre se usan. Sus recetas siguen en el kit.

**Una carpeta por versión** (`v1/`, `v2/`…), y una versión nunca pisa a la anterior. *Propuesta,
pendiente de validar:* al cerrar una versión se quedan su PDF, su PPTX si se pidió y su feedback; se
borran sus renders, capturas y builds intermedios. Solo la versión vigente conserva renders.

**Al cerrar una versión**, las anteriores se archivan siempre y va un mensaje corto para el equipo,
de los que se mandan por WhatsApp: qué es, qué versión, qué cambió y dónde está. La convención de
nombres está en `LEARNINGS.md`, Versiones y entrega.

## 7. Dónde vive cada cosa

**El kit vive en `main`.** Es documentación, no producto ni features, así que no hay una rama larga
del kit: cada cambio sale de `main` en una rama corta, entra por PR con el CI en verde y la rama se
borra. Quien arranque un deck trabaja sobre `main` actualizado.

Este repo es **público**. La regla 1 de `AGENTS.md` no tiene excepciones.

| Va al repo | Se queda fuera, en `examples/_local/` o una carpeta local |
|---|---|
| El engine, los builders, los assets | El deck real con nombres, cifras y verbatims |
| Los rulebooks y este canon | Los CSV y cualquier exportación |
| Los fragmentos de `slides/` con placeholders | `PROVENANCE_AND_CHANGELOG.md` de cada caso |
| El índice de referencias por función | El índice de referencias por cliente |
| `templates/` | Los términos comerciales y los montos |

Estructura de una carpeta de trabajo:

```text
<entregable>/
├── inputs/            brief, notas de discovery, queries, exportaciones
├── work/              scripts, perfiles, muestras, renders, qa
├── index.html         la fuente maestra
├── noisia-tokens.css  deck.css  deck-components.css  deck-stage.js  logo_norm.svg
├── assets/            tb-map.png, cover-illustration.png
├── PROVENANCE_AND_CHANGELOG.md
├── GUION_POR_SLIDE.md   solo si se pidió
└── <Nombre>.pdf       y, si se pidieron, <Nombre>.html  <Nombre>.pptx
```

`index.html` es la fuente. El PDF, el HTML portátil y el PPTX son salidas y no se editan como
fuente.

**El PPTX es una salida admitida de un estudio**, solo cuando se pide (§6), y tiene su límite: se
ve igual que el PDF y su texto se edita, pero no sobrevive un rediseño. Un cambio de estructura o de
layout se hace en `index.html` y el PPTX se vuelve a sacar. Se saca con
`builders/build-pptx-dom.py <deck>/index.html <salida>.pptx`, que convierte el deck tal como lo
dibuja Chrome: texto, cajas, líneas y barras nativas y editables; lo curvo de una gráfica va como
imagen y el fondo de cada slide como imagen detrás. `builders/build-pptx.py` es otra cosa: arma un
deck desde su propio spec (`deck.json`) y no convierte un estudio. Antes de entregar se abre el PPTX
en el programa del cliente (Slides, PowerPoint o Keynote) y se compara contra el PDF slide por slide:
el interlineado de cada programa mide distinto, y una cursiva sale recta si la cursiva de Google Sans
no está instalada donde se abre.

## 8. Definition of done

El entregable está terminado cuando alguien que no participó puede responder, solo con el
artefacto y su registro:

1. Qué pregunta responde y para qué decisión.
2. Qué entró al corpus, qué se excluyó y por qué.
3. Qué significa cada número y cuál es su denominador.
4. Cómo regresar de un hallazgo a sus menciones reales.
5. Qué afirmaciones son exactas, cuáles direccionales y cuáles exploratorias.
6. Qué no puede concluirse con esta base.
7. Cuál es el siguiente paso.

Y la revisión técnica pasa:

- [ ] `grep -c '—' index.html` da `0`.
- [ ] No quedan `{{PLACEHOLDER}}`, comentarios ni TODO visibles.
- [ ] Donde hay dato, el footer es la acotación de la slide en una línea; la línea de marca va solo
      donde no hay referencia. La numeración `NN / TOTAL` es correcta.
- [ ] Se enlaza `deck-components.css` y el `<style>` del deck no redefine sus clases
      (`check-styles.py` avisa cuando una regla propia es una clase del engine sin acotar, y falla
      con `zoom`, con `font-size` o `background` sobre una clase del engine, y con un título de
      slide de contenido por encima de la escala).
- [ ] `builders/qa-study.py index.html --pdf <pdf>` pasó: check-styles, check-plan, check-corpus,
      leak-check, check-quotes, check-deck, qa-layout y check-pdf limpios sobre el `index.html`
      final y su PDF (en una XL, `qa-layout` con `--title-lines 1` en `work/qa.json`). Cada salida
      de emergencia usada lleva su motivo en el changelog.
- [ ] `builders/check-corpus.py work/corpus.json --deck index.html` pasó: cada búsqueda con su
      versión total exportada, la diferencia por red en el registro, el total recolectado en el deck y
      ninguna cifra de la muestra.
- [ ] Cada slide se renderizó a 1920 × 1080 y se vio, no solo se leyó en código.
- [ ] El PDF se revisó página por página, y después del último cambio se volvió a renderizar.
- [ ] `builders/leak-check.py --collected <total>` pasó limpio sobre slides y notas del orador:
      sin nombres del brief, sin vocabulario de proceso y sin cifras de análisis o de muestra.
- [ ] Cada verbatim tiene liga, plataforma y fecha, y está literal en su fuente (`check-quotes.py`).
- [ ] Hay imágenes reales en el deck: posts, videos o anuncios con su pie, que pasaron el Quality
      Gate y el Size Gate (`LAYOUTS.md`). En todo estudio y toda muestra, no solo en un pagado.
- [ ] Cada marca nombrada lleva su logo real, y cada hallazgo principal su serie en el tiempo y su
      corte por canal.
- [ ] Antes del builder se escribió, y se avisó en el chat, `DENSIDAD_VS_REFERENCIAS.md` en la carpeta del caso: la tabla de
      densidad contra los dos estudios aprobados más recientes del índice, sea pagado o freebie, con
      la ruta y el sha256 del índice y de las dos referencias. El estudio abre con la capa "todo a la
      vez": panorama, todos los temas con su curva y un mapa de calor (`LAYOUTS.md`).
- [ ] `PEDIDOS_DEL_CLIENTE.md` lista cada pedido (marca, periodo, entregable, formato) con su fuente
      y su fecha, sacado del brief, la transcripción y todos los correos del hilo. Cada pedido tiene
      su assert en el builder, y el hilo se releyó completo antes de entregar.
- [ ] Cada pregunta del brief tiene su campo codificado con datos, o se declaró vacía en las tres
      frases y en la slide de método.
- [ ] La retrospectiva del caso (`CAMBIOS_PROPUESTOS_AL_PITCH_KIT.md`) se escribió con el prompt de
      retrospectiva de `PROMPTS.md`.
- [ ] Ningún dato de cliente entró a este repo.

## 9. Deuda del kit

Lo que se construyó más de una vez y ya quedó en el engine, verificado con un render de prueba de
cada componente:

| Promovido | Dónde vive ahora |
|---|---|
| `.card`, la card de superficie que cada deck redefinía | `engine/deck-components.css` |
| El bloque de canales, `.roles` y `.role`, con su barra `.rbar` | `engine/deck-components.css` |
| La portada con ilustración, `.cover-art` y `.cover-copy` | `engine/deck-components.css` |
| El mapa T&B con sus labels de empuje y freno, `.tbmap` | `engine/deck-components.css` |
| Las cards de permiso por capa, `.lperm` | `engine/deck-components.css` |
| La rejilla que explica un marco, `.fwg` y `.fwc` | `engine/deck-components.css` |
| Portada de estudio, las cuatro capas, canales y método | `slides/cover-study`, `slides/tb-layers`, `slides/channels`, `slides/method`, registradas en `catalog.json` |
| El enlace a `deck-components.css` en el shell | `engine/deck-template.html` |
| `.atmos.plain`, que apaga el blob cyan en la portada | `engine/deck.css` |
| La acotación en el footer, `.slide-footer.with-note` con `.fnote`, y el footer por encima de una imagen a sangre | `engine/deck.css` |
| `justify-content: safe center` en `.mid` y `.hero-stack`: lo que no cabe ya no sube encima del título | `engine/deck-components.css`, `engine/deck.css` |
| El glosario, `.gloss.big` y su fragmento con ícono por término | `engine/deck-components.css`, `slides/glossary` |
| Los asserts de cada caso: citas literales, corpus con su versión total, huecos y llenado | `builders/check-quotes.py`, `builders/check-corpus.py`, `builders/qa-layout.py` |
| Las compuertas de forma, datos y PDF (dic 2026): solapes, título por alto real, hermanas alineadas, un tamaño por rol, relleno, íconos, cifras cruzadas, referencias y procedencia, capa en un T&B, ligas y fondos del PDF | `builders/qa-layout.py`, `check-deck.py`, `check-plan.py`, `check-pdf.py`, `qa-study.py` |
| El bloque del capítulo de una XL: tablero, tres lecturas y el cierre "para la campaña" con su ilustración | `slides/chapter-dashboard`, `slides/three-readings`, `slides/campaign-panel`, `assets/illu/` |
| Dónde actuar como tabla por capa, la siguiente fase con Noisia y el método en anillos | `slides/where-to-act`, `slides/next-phase`, `slides/method-rings` |
| El KPI con ícono y base, el mapa de calor por marca con su guía de lectura y la banda de rango | `.kpi .kbase`, `slides/brand-heatmap`, `.readguide`, `.rband` |
| La portada a sangre con el fundido horneado y su comprobación de luminancia | `builders/cover-fade.py` |

Los nombres cambiaron al promoverse: lo que en un deck se llamaba `.vgrid` y `.vc` aquí es `.fwg`
y `.fwc`, y `.layer-permissions` es `.lperm`. Si abres un deck viejo, esa es la equivalencia.

Lo que sigue pendiente:

| Pendiente | Por qué importa | Prioridad |
|---|---|---|
| El mapa de recorrido con sentimiento neto, como fragmento | Sirve para cualquier estudio con fases y una métrica por fase, no solo para Journey Friction Mapping. Hoy vive en el generador de un caso | Media |
| Declarar en un solo lugar la jerarquía de fases de un journey | Tres documentos dan tres respuestas: emergen del corpus, set canónico de siete, o default de cinco. Dos de ellos viven en el repo de website | Media |
| Migrar los decks entregados al engine enlazado | Siguen cargando su bloque inline. No urge, pero el siguiente que se toque debería migrarse | Baja |
| Fragmentos para hipótesis, mapa, espejo y kanban | Los componentes ya están en el engine, falta el fragmento con placeholders | Baja |
| La composición título · bloque · pie en el engine | Tres casos la construyeron con clases propias (`.mid.lay` con `.cblock` y `.pie`, o `flex:1` en línea) para no dejar el contenido arriba con media lámina vacía | Alta |
| Helpers de gráficas analíticas en el engine | Series (`lines`), barras verticales, calor, sparkline, logo a tamaño óptico, tarjeta de video con Size Gate y cita con assert literal. Un pagado los hizo todos a mano en SVG dentro de su builder | Alta |
| Un helper de logos a tamaño óptico | Recortar cada logo a su tinta y dibujarlo con la misma área visual (`LAYOUTS.md`, galería). Hoy cada caso lo resuelve a mano | Media |
| Un generador de queries con cláusulas compartidas | `builders/check-queries.py` ya las valida; falta el que las arma desde bloques definidos una vez (`DATA.md` §3). Dos casos tienen el suyo en `work/build_queries.py` | Media |
| Un `builders/pdf-light.py` | Aligerar un PDF saltando las imágenes con transparencia (§6). Hoy cada caso trae su script | Media |
| Una paleta oscura sin rojo en `gen-backgrounds.py` | Para temas sensibles, donde el rojo se lee como alarma (`LAYOUTS.md`) | Baja |
| Coherencia de cifras en los correos del Data API | Antes de enviar, validar que nuevos ≤ traídos, entregados ≤ generados y que los estados sumen el total; si no cuadra, no sale (`NOTIFICATIONS.md` regla 6). Hoy no se comprueba | Alta |
| El núcleo de entrega de datos como builder | Streaming, id estable, zona horaria, baldes, vacío contra cero (`DATA_DELIVERY.md` §11). Se extrae cuando un segundo caso lo use igual; hoy está en el registro de un caso | Media |
| Lo que le falta al builder de video | `VIDEO.md` §8: que el website use las escenas de `packages/motion` en lugar de su copia, los efectos de sonido en la mezcla, cuatro patrones de deck y tres gráficas, y la primera pieza real de cada formato con voces escuchada por una persona | Media |
| Un builder multimercado | Un estudio en tres mercados armó su propio builder por país, alimentado por un módulo de narrativa, más un builder del resumen transversal. La propuesta: un builder por familia con un JSON por mercado | Media |
| El mapa de calor día × tema y la marca de bandera | Se pidieron y gustaron en el estudio multimercado; viven como estilos inline de su builder. La card de recomendación ya está en `slides/campaign-panel` | Media |
| Fragmentos del embudo de corpus, la slide de subtemas y la galería | Salieron de un estudio multimercado y se describen en `LAYOUTS.md`; falta sanitizarlos como fragmentos | Media |
| Probar el PDF que exporta LibreOffice en el sandbox de claude.ai | Google Slides ya se probó y se ve igual que la vista previa. El PDF del sandbox, con la fuente empaquetada, falta verlo en una corrida real de la skill | Media |
