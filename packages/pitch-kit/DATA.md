# Datos · de exportación a evidencia defendible

> La capa de ejecución. `METHODOLOGY.md` dice **qué se puede afirmar y con qué fuerza**, y de
> dónde sale el corpus (LQL, sourcing, reglas de query). Este archivo dice **cómo se ejecuta**:
> inventario, ETL, controles, codificación y contratos de salida. Es agnóstico al sujeto, al
> proveedor y a la industria. Funciona con social listening, reviews, tickets o cualquier corpus
> conversacional.

Cuatro principios sostienen todo lo demás:

1. Cada mención conserva su origen.
2. Los archivos se procesan en streaming.
3. Un conteo se publica solo después de pasar sus controles.
4. Todo hallazgo cualitativo regresa a una mención y un hilo reales.

La meta no es resumir un archivo. Es construir evidencia que alguien pueda revisar, comparar y
usar para decidir.

## 1. Modelo mental

```text
brief
  ↓ alcance y pregunta de decisión
  ↓ queries y exportaciones          (METHODOLOGY.md)
  ↓ inventario y manifiesto
  ↓ perfilado en streaming
  ↓ reconciliación y pruebas de pertinencia
  ↓ normalización, deduplicación y solapamiento entre queries
  ↓ lectura por publicación, comentario, hilo, canal y tiempo
  ↓ taxonomía conocida y descubrimiento emergente
  ↓ codificación y selección de verbatims
  ↓ hallazgos, límites y procedencia
```

## 2. Lo que se cierra antes de procesar

Si una respuesta cambia el universo, no se asume. Se documenta.

1. La pregunta de investigación en una frase.
2. Sujeto, geografía, idioma y periodo.
3. Qué fecha está completamente cerrada.
4. Si el trabajo es agnóstico, de marca o comparativo.
5. Qué decisión toma quien recibe el análisis.
6. Qué query representa el universo y cuáles son cortes, contexto o competidor.
7. Si los archivos traen el universo completo o una muestra.
8. Qué totales del tablero existen para reconciliar.
9. Qué idiomas y canales se conservan.
10. Qué exclusiones, homónimos y ruido se esperan.
11. Qué base contesta cada pregunta del brief, dicha por pregunta. Una pregunta por marca no se
    contesta con un corpus de temporada que trae una decena de piezas por marca: necesita su propia
    query o se dice que no se contesta (`METHODOLOGY.md` §4.9).

**Cuando el usuario no tiene las respuestas, se investigan antes de escribir una query.** Es una fase
fija entre el brief y las queries, y corre en paralelo mientras se revisa la vara de calidad. En un
caso, el usuario no sabía qué productos entraban ni si una submarca contaba, y un desk research con
fuente por afirmación cambió tres decisiones de universo: el grooming de un competidor era la mayor
parte de su portafolio, una submarca se vendía con el nombre de la marca, y la marca vendía otra
categoría con la misma palabra. El encargo estándar:

- portafolio por marca en el mercado, con precios de retailer, y el dueño de cada competidor del
  brief: en un caso, el brief listaba como competidor una marca hermana del mismo portafolio, y el
  desk research la atrapó antes de la primera query;
- homónimos y ruido;
- vocabulario local de la categoría, el que la gente usa y no el del brief;
- cobertura de las bibliotecas de anuncios (`METHODOLOGY.md` §7);
- calendario comercial del periodo.

Cada afirmación lleva su URL y su nivel de verificación: fuente primaria, prensa o inferencia.

## 2.5 Si el corpus no alcanza

Cuando el volumen queda debajo del piso del método, hay **tres salidas**, no dos, y la tercera es
la que suele salvar el trabajo:

1. **Bajar el alcance del método.** Menos ejes, menos capas, y se declara.
2. **Ampliar la ventana.** Solo si el periodo más largo sigue respondiendo la pregunta.
3. **Subir el sujeto a categoría.** El estudio deja de ser sobre la marca y pasa a ser sobre su
   categoría. **La marca no se saca: se lee dentro del corpus de categoría**, y su silencio deja de
   ser un hueco para volverse un hallazgo medible.

La tercera funciona porque cambia la pregunta sin abandonarla. En un caso real el corpus de marca
daba 260 menciones contra un piso de 800; al subir a categoría, el hallazgo central resultó ser
justamente el silencio, 1,911 de 1,934 menciones de categoría no nombraban a ninguna marca. Eso no
se podía afirmar desde el corpus de marca, porque ahí no había con qué comparar.

## 2.6 La conversación total va primero

El estudio se cobra por la conversación que mide (§25), así que **la primera búsqueda es la de la
categoría completa**, no la de las preguntas. En un caso de alimentos en un mercado chico, la primera
versión buscó hábitos y ocasiones de consumo con el país exigido en el texto y salieron 434 voces; la
búsqueda de toda la categoría traía 31,566 menciones, y con las demás búsquedas, 104,486. Se rechazó
por chica. El orden:

1. **La categoría completa** (rol universo principal, §3): el producto y todas sus formas de
   nombrarlo, en el mercado. Da la cifra total que ve el cliente.
2. **Las búsquedas por pregunta** (ocasiones, hábitos, marcas, temas): cortes temáticos que se leen
   dentro del total, no en su lugar.

Quien arma las queries piensa en el entregable, no solo en el brief: qué cifra va a ver el cliente
arriba, y qué búsqueda la sostiene. El plan nombra las dos capas antes de correr nada.

## 2.7 El vocabulario local amplía la búsqueda

Si con el país la conversación sale chica, la cifra no se acepta: primero se aprende cómo se nombra
ahí el producto. Lo que conocemos de una categoría no es como se dice en cada mercado.

1. Se leen las primeras menciones pertinentes (unas 100 a 200, de la vista previa o del primer
   export) y se listan las formas locales: apodos del producto, regionalismos, platos, usos, marcas
   locales.
2. Esas formas entran a la query (rol referencia indirecta, §3) y se vuelve a contar.
3. Con vocabulario propio del mercado, **el filtro de país puede salir**: se asume, de forma
   direccional, que quien habla así está ahí. Solo entra sin país una forma que no se usa igual en
   otros países: en la vista previa, la mayoría de lo que trae con país tiene que ser del mercado
   objetivo. Si no, se queda con su ancla de país (§8).
4. Cada vuelta queda en el registro: qué formas entraron, de qué menciones salieron y cuánto sumó cada
   una. Se repite mientras una vuelta traiga formas nuevas.

## 2.8 Un mercado chico no es un estudio chico

Va a haber clientes y preguntas chicos. La respuesta no es un deck delgado sino leer con todas las
fuentes que ya tenemos, **declaradas desde el plan y no al final**. Todo estudio, pagado o freebie:

| Fuente | Qué dice | Cómo |
|---|---|---|
| Conversación social | Lo que la gente dice en público | La escucha, §3 y `SENTIONE.md` |
| Búsquedas | Lo que busca en privado: volumen, serie de 48 meses, Share of Search | Searchbuzz junto a Google Trends, `METHODOLOGY.md` §4.7 |
| Asistentes de IA (GEO) | Qué responde la IA a las preguntas del estudio | `METHODOLOGY.md` §4.10 |
| Anuncios | Qué prometen las marcas | Bibliotecas de anuncios, `METHODOLOGY.md` §4.7 |
| Desk | Prensa, datos oficiales, precios | Con fuente y fecha por afirmación |
| Portales de empleo | Reseñas (lo que se vive al trabajar ahí) y vacantes (lo que se promete) | Por empresa, cada uno en su base (abajo) |

**Las fuentes conviven.** Cada pregunta se responde con la combinación, en la misma slide o el mismo
capítulo, no con una slide por fuente al final. La portada y el método dicen desde el inicio con
cuántas fuentes se leyó, no solo social listening. La conversación social sigue siendo la base que se
codifica; las demás no se suman a su cifra ni se codifican en T&B, pero son fuentes del estudio y se
cuentan como tales.

**Si falta una fuente, se busca en este orden** (decidido el 7 dic 2026):
1. Lo que ya tenemos: SentiOne, Searchbuzz, desk research y registros públicos.
2. Los planes gratis de RapidAPI, sin volver a pedir permiso. La llave vive en el `.env.local` de la
   copia de desarrollo del repo y nunca se imprime ni se pega.
3. Un plan pagado, solo con su costo a la vista y el sí del usuario.

**Portales de empleo, en un estudio de empleador o de talento.** Son una fuente aparte: se codifican
con el mismo libro, en su propia base, y **nunca se suman a la conversación total** ni se mezclan con
sus porcentajes. Las citas van sin autor ni puesto. Además:
- **La presencia de un empleador se mide buscando por la empresa**, nunca con una muestra por puesto
  y lugar. En un caso, por puesto y destino salía un puñado de vacantes y "casi no publica"; por
  empresa, el portal anunciaba decenas de veces más, además de su bolsa propia y otros portales.
- **Las reseñas se comparan solo dentro del mismo portal**: cada portal empuja distinto (uno pide
  pros y contras y lleva a lo mixto). Las estrellas no son dirección: la dirección sale del texto.
- **Una tendencia de varios años** se pondera por la mezcla de portales de cada año; si la mezcla
  cambia, la tendencia va como pregunta, no como hallazgo.
- Google Reviews es voz de cliente, no de empleado (`SENTIONE.md` §2).

En el deck se nombra el portal de donde sale el dato (un sitio de reseñas de empleo, una tienda de
apps), nunca el scraper. Lo que se baja por scraper no va en una entrega de datos crudos: su
redistribución no está verificada (`DATA_DELIVERY.md` §2.3).

## 3. Contrato de entrada

### Por archivo se registra

Nombre, tamaño, query asociada, rol analítico, periodo solicitado, fecha de exportación, zona
horaria, total mostrado por la plataforma, si es universo o muestra, versión vigente y versión
sustituida.

### Roles de query

El error más caro del método es sumar queries que contienen las mismas menciones.

| Rol | Función | Regla de volumen |
|---|---|---|
| Universo principal | Dimensiona la conversación del sujeto | Puede sostener el total general |
| Corte temático | Aísla un tema dentro del universo | No se suma al universo |
| Referencia indirecta | Recupera formas de nombrar que el ancla principal no cubre | Se reporta aparte hasta medir solapamiento |
| Narrativa emitida | Sigue mensajes y contenidos propios | No equivale a percepción recibida |
| Contexto | Describe el entorno de la conversación | No se suma como percepción del sujeto |
| Competidor | Permite comparación independiente | Universo propio y llave de entidad propia |

### Esquema mínimo

Los nombres de campo cambian entre proveedores. El esquema lógico necesita equivalentes de:
identificador, tipo de mención, título, autor, texto propio, fecha, contexto o publicación padre,
liga, dominio, grupo de fuente, sentimiento del proveedor, interacciones, idioma, país e hilo.

La ausencia masiva de autor, país o geolocalización no se corrige inventando datos. Se convierte
en una limitación explícita del entregable.

### Las queries se entregan armadas

El entregable de queries es **una query final por línea, lista para pegar**, con su nombre corto
arriba y la configuración de interfaz al lado, idioma, país, ventana y fuentes, porque eso no cabe
dentro de la query. Nunca "combina el bloque A con el B": ese ensamblado manual es donde se cuelan
los paréntesis mal cerrados.

El razonamiento de por qué cada query quedó así se documenta aparte. Las dos cosas valen, pero la
que se usa es la lista para pegar.

**Las queries se generan con un script, no se escriben a mano.** Varias queries comparten cláusulas
largas (un contexto de 50 términos, un NOT común) y escritas a mano se desalinean al primer ajuste;
esa igualdad es justo lo que hace comparables a las marcas entre sí. El script define cada cláusula
una vez, arma las queries y escribe el `queries.md` con la tabla de interfaz. Antes de entregarlas,
`builders/check-queries.py queries.md` valida paréntesis, comillas, comodines, operadores que la
herramienta no soporta, em dash y el gemelo sin acento de cada término acentuado. Dos casos
atraparon con eso errores que habrían llegado a la interfaz.

**Se pegan desde el archivo, no a mano.** Una query universo puede ser una sola línea de 8 mil
caracteres. Si el chat opera la herramienta, la copia con `LANG=en_US.UTF-8 pbcopy` desde lo que
generó el script y compara la longitud del campo después de pegar (`SENTIONE.md` §3).

## 4. Lectura segura del archivo

Configuración típica de una exportación de listening: codificación `utf-8-sig` para absorber el
BOM, delimitador `;`, lectura por iteración, límite de campo ampliado por los saltos de línea
dentro del contenido, fechas parseadas como fecha y números limpiados antes de convertir.

**Streaming, no licuadora.** Los archivos llegan a cientos de megabytes. En una sola pasada, con
acumuladores, se obtiene todo lo que hace falta para decidir: filas totales, fechas mínima y
máxima, conteos por fuente, tipo, sentimiento y mes, campos faltantes, identificadores únicos y
sus colisiones, hilos y ligas únicas, anclas de pertinencia, indicadores de ruido, los registros
de mayor interacción y una muestra aleatoria reproducible. Se fija la semilla y se registra.

**El mojibake se repara en la fuente.** Una red puede traer UTF-8 leído como cp1252 (`vocÃªs`,
`â€”`, `ðŸ˜€`), en una fracción chica de las menciones y sin aviso. El ETL pasa texto, título y
contexto por `fix()` de `builders/textfix.py` antes de todo lo demás, como campos derivados (§10); la
muestra que sale del ETL hereda la reparación. Nunca se corrige en la cita. `textfix.py export.csv`
cuenta las filas afectadas por columna, y `check-quotes.py` falla si una fuente todavía lo trae.

**`python3 -I` solo para lo que lee descargas.** El modo aislado ignora los paquetes instalados
para el usuario, numpy incluido. Los scripts que leen un archivo recién descargado corren con `-I`;
los de análisis que necesitan esos paquetes corren sin él, desde su propia carpeta de scripts y con
la ruta de los datos como argumento.

## 5. Periodo comparable

Nunca se compara un día o un mes incompleto contra periodos cerrados. Se define explícitamente
`period_start`, `closed_before`, `exported_at` y la zona horaria, y la regla de inclusión es
`period_start <= created_at < closed_before`.

**La ventana entregada puede no ser la pedida.** Las interfaces suelen exportar su ventana rodante
y no la que se escribió en el formulario, con los dos extremos partidos. El inventario registra las
dos, la pedida y la entregada, y **el periodo comparable se deriva de la entregada**.

Si la exportación incluye el día en curso, esas filas se conservan en el inventario, se excluyen
del análisis comparable y se reporta cuántas fueron.

**Zona horaria: colchón en la interfaz, corte en el ETL.** No se asume la zona de una exportación.
En SentiOne, `Created` salió en UTC en cuatro de cinco casos operados por el chat y en la zona del
perfil en el quinto (`SENTIONE.md` §6), y en casos anteriores en hora de París o de Lisboa: UTC es la
hipótesis de partida, no el supuesto, y el primer archivo la confirma o la tumba. Meltwater salió en
hora de la Ciudad de México. La prueba rápida, sin evento: la última `Created` del archivo contra la
hora de descarga; si la primera queda después, la zona no es UTC. La conversión se hace con la zona
de la cuenta y su cambio de horario, nunca con un offset fijo. Si la ventana de la interfaz se escribe
en fechas locales, se pierden horas de un extremo y se cuelan del otro. La ventana de la interfaz
lleva un día de colchón en cada extremo, el corte exacto se hace en el ETL en hora local, y la zona
de cada herramienta va en el manifiesto. Si no está declarada, se deriva del valle de actividad: en
un caso, el valle de 9 a 11 h solo tenía sentido como 2 a 4 de la mañana locales.

**Si el caso no cabe en la ventana del estudio, van dos ventanas, declaradas.** En una reputación,
el episodio había empezado un año antes del periodo pedido: el caso se escuchó en su ventana larga y
la conversación total se quedó en la del estudio. Cada cifra dice de qué ventana es, y
`corpus.json` declara la que abarca las dos.

**En sitios web, la fecha es de captura, no de publicación.** Un mismo id con otra fecha es la misma
nota recapturada: se conserva la fecha más antigua por id.

## 6. Perfilado

Cada archivo produce un perfil con cuatro bloques:

- **Cobertura.** Filas exportadas, filas dentro del corte cerrado, filas del periodo parcial,
  primera y última fecha, fechas inválidas.
- **Composición.** Fuente, tipo, sentimiento del proveedor, idioma, país, mes o semana.
- **Completitud.** Autor, país, geolocalización, texto, liga e hilo vacíos.
- **Identidad y concentración.** Identificadores únicos y repetidos, filas exactamente repetidas,
  hilos y ligas únicas, participación de los diez hilos más grandes y de las diez ligas más
  repetidas.

El perfilado es un diagnóstico del corpus. Todavía no es un hallazgo sobre la audiencia.

**Y declara lo que la base no trae, con esa palabra.** No solo los campos presentes: los ausentes.
Es lo que protege al analista cuando alguien en la sala pide una lectura que la base no sostiene. En
el deck, un límite de cobertura se dice como límite de la plataforma, en una línea (§25).

Caso típico: el cliente pide leer los canales como generaciones, que una red son los de más de 40 y
otra los que vienen. La lectura puede ser razonable y hasta usarse, pero **el corpus no trae edad**.
Lo que sí se mide es en qué canal aparece la marca y en cuál no. Se escribe así, con el dato
ausente nombrado: *el corpus no trae edad; leer los canales como generaciones es una
interpretación, no una medición.* Esa línea va en la slide de alcance y en la acotación de
cualquier slide que dé ese salto.

## 7. Reconciliación contra el tablero

El total del tablero y el número de filas pueden diferir por fuentes no incluidas en el widget,
agrupaciones distintas de tipo de contenido, hora de captura, exportación posterior al screenshot,
límites de la plataforma o registros añadidos entre consultas.

Se suma el desglose por fuentes del tablero, se cuentan las filas por la misma clasificación, se
aíslan las categorías presentes en uno solo de los dos, se comparan los timestamps y se explica
toda diferencia material.

No se elige el número que se ve mejor. Se usa el número cuya definición coincide con la
afirmación que se va a hacer.

**Cada participación declara su denominador, y el de canales es el corpus depurado.** En un caso
real, el reparto por canal se calculó sobre el subconjunto codificado en lugar del corpus
depurado y el titular de la slide salió invertido: 42% contra 68%. La cobertura del clasificador
es una base válida para lo que se codificó, nunca para describir dónde vive la conversación.

**La base de toda estimación por participación se declara y se asserta contra el total del
tablero.** Una estimación base × participación (la voz de personas de una marca, la voz pertinente
de un tema) toma su base del total social del tablero o de su API, nunca del número de filas de un
export, que puede venir con tope y mezclar dos generaciones de query. En un caso la nota del método
declaraba una base y el código usaba otra: con la declarada, el ranking de marcas se reordenó. El
build compara la base que usa con la que dice la nota y falla si no coinciden.

**La mezcla de redes de lo que se codifica se compara con la del contador.** El export con
`rawText:` puede traer una red a una fracción de su peso en el total: en un caso, TikTok pesaba en
el texto codificado varias veces menos que en el total de cada marca, y la lectura de emociones y
necesidades hablaba sobre todo de otras redes. Si una red cae a menos de la mitad de su peso en el
total, se dice en el método o se estratifica la muestra por red.

**La participación por capa se calcula por mención única, con su assert.** Una mención con dos temas
de la misma capa cuenta una vez en esa capa. En un caso la primera versión sumó por tema y entregó
56% donde el dato era 37%. El build verifica que cada participación salga de menciones únicas y que
el denominador sea el declarado.

**Un archivo con más filas que el tablero** (de 108% a 119% en un caso) es una diferencia de
definición, no un error, y se reporta así; unas pocas filas de más (+1, +11, +189) son menciones
indexadas entre el conteo y la descarga. **Tramos de menos de 100 mil filas y una exportación a la
vez en toda la cuenta**: en una cuenta salieron completos archivos de 164 mil filas, pero en otras un
export de 216 mil se cortó a los 40 MB, uno de 97 mil falló sin aviso y cuatro pedidos seguidos se
cancelaron entre sí. Cada archivo se cuenta con lector CSV contra el contador de la vista, con
`builders/wait-export.py` (`SENTIONE.md` §5).

**Una sola vista para los totales, dicha en el método.** El resumen del tablero y el contador de la
vista de menciones difirieron 3% para el mismo proyecto y ventana, y la API del tablero otro tanto.
La diferencia no es fija: la analítica del tablero y su API no cuentan comentarios de YouTube, que
la vista y el export sí traen, así que difieren en lo que pese YouTube en la query (en una prueba de
un día, una quinta parte). Se elige una por estudio y no se mezclan; para el corpus manda la
exportación. Si los totales salen por
la API, se comprueba que el filtro movió el número: un parámetro mal escrito devuelve el total sin
filtrar, sin error (`SENTIONE.md` §4B).

**La exportación recortada es un caso esperado, no una anomalía.** Un proveedor puede entregar una
fracción de lo que su propio tablero reporta, y no avisa: en un caso medido, 87,843 filas contra
234,930 del tablero, un 37%. Consecuencia operativa: **ningún volumen crudo de archivo se presenta
como el total de la conversación.** Si no hay totales de tablero con qué comparar, el gate B queda
abierto y se declara en la slide de método.

## 8. Pertinencia y contaminación

Antes de clasificar temas se comprueba que el query recuperó lo que debía. Se construyen reglas
de ancla para sujeto, geografía, tema de alta confianza, variantes ortográficas y alias, y reglas
separadas de ruido para homónimos, otras geografías, sentidos comunes de una palabra de marca,
noticias ajenas que secuestran el término y temas parecidos que no responden la pregunta.

Cuatro clases más que conviene buscar desde el principio. Las cuatro pasan el filtro de marca
perfectamente y ninguna habla de la experiencia:

- **Contenido comercial de terceros.** Respuestas de community manager de *otras* marcas que listan
  dónde comprar y de paso nombran al sujeto.
- **La marca usada como referencia de dirección.** Negocios ajenos que se ubican con ella. Puestos,
  bases de transporte, anuncios de venta.
- **Cluster de entretenimiento.** Un personaje o activo de marca que se vuelve fenómeno cultural
  arrastra festival, conciertos y televisión. En un caso fue el 14% del corpus de un competidor.
- **El ancla en otro idioma o dialecto, o dentro de un handle.** La palabra existe en otra lengua o
  en un dialecto y trae su conversación, o vive en el handle de una cuenta que recibe respuestas.
  En un caso, casi una de cada diez menciones únicas era el ancla en un dialecto de otro país, en
  comentarios de Facebook, y otras decenas eran respuestas a una cuenta con la palabra en el
  handle. Se busca en el perfil del primer export.

**Una marca que existe en varios países se resuelve por la cuenta, no solo por el campo país.** En
un caso de telco con el mismo nombre en tres mercados, casi la mitad del crudo era de los otros dos
(hasta 79% en algunas consultas) y el campo país venía vacío en un tercio. Lo que resolvió la
geografía fue el post padre: la página de Facebook y el handle de TikTok donde vive el comentario
dicen de qué país es la conversación, y el texto del padre confirma. A eso se suman señales del
texto propio: comunas y regiones, instituciones locales, modismos, moneda, el handle de soporte de
la marca en ese país. Una mención sin país y sin ninguna señal **no entra a ciegas**: en ese caso,
las que sí traían país y tampoco tenían señal eran del mercado objetivo solo en 60%. Se leen y se
decide una por una, o quedan fuera.

**Lo mismo vale debajo del país.** En un estudio de un estado, tres de cada cuatro menciones de la
query principal solo traían el nombre del estado en la publicación que comentaban, casi siempre de
un medio nacional. El texto propio no alcanzaba: "ya no se puede salir" en la página de un medio
local es voz local aunque no nombre el estado. El criterio que funcionó fue doble: página local, o
municipio o primera persona local en el texto propio. Lo que solo menciona el estado desde una
página nacional se mide aparte, como "el país mirando al estado", y las dos conversaciones se
comparan: afuera pesaba más el narco en el poder; adentro, también la luz, los hospitales y el
maíz. La lista de páginas locales es un insumo versionado del caso.

**Las reglas de pertinencia son filtro de candidatos, no juez.** En un estudio, tres versiones de
reglas llegaron a 82% a 100% de recall, pero con precisión de 43% a 88% según el corpus. Se miden
las dos leyendo una muestra por corpus (50 bastan para ver el orden de magnitud), se usa la regla
para quedarse con candidatos y la pertinencia final la decide la lectura. Los juicios de esa
lectura se guardan en un archivo, porque son la evidencia del gate C.

**Las páginas web llegan completas.** Un sitio o un blog trae la página entera, menú y pie
incluidos, y el ancla puede estar a mil palabras del tema. Para esas fuentes se exige cercanía en
el ETL: ancla y tema a no más de 25 palabras, en el texto propio, no en el contexto. Un sitio de
prensa local puede traer el ancla en todas sus notas, por una barra lateral o un menú: se excluye el
dominio o se exige el ancla en el cuerpo de la nota.

**El uso figurado se mide aparte, no se tira en silencio.** En un estudio de ingredientes, 205
menciones eran un meme que usa el nombre de una planta medicinal para hablar del ardor en política
y futbol. No son voz de consumidor, pero dicen que el ingrediente es parte del habla cotidiana, y
eso alimenta la lectura cultural. Se cuenta como clase propia y se decide después de leerla.

**Datos de donación en descripciones de YouTube.** En bancos y fintech, la versión sin `rawText:`
de una marca puede llegar a millones porque los comentarios heredan la descripción del video, con
el bloque de cuenta para donativos. En un caso, una marca bajó de millones a decenas de miles con
`rawText:`. El ETL marca ese bloque con una regex genérica, revisa una muestra y lo cuenta como
ruido:
`(?i)\b(chave\s+pix|pix|ag[eê]ncia|conta(?:\s+corrente|\s+poupan[cç]a)?|clabe|cbu|cvu|iban|swift|n[uú]mero\s+de\s+cuenta|cuenta\s+bancaria)\s*[:#]?\s*(\d[\d .\/-]{3,}|[\w.+-]+@[\w.-]+|[A-Z]{2}\d{2}(?: ?\d{4}){2,})`,
con dos llaves distintas o más en el mismo texto. La conversación total de YouTube ya va por texto
propio (§25).

Si un archivo falla pertinencia: se conserva la versión anterior como evidencia de control, se
corrige el query, se exporta de nuevo, se comparan volumen y anclas, se mide cuánto del archivo
corregido ya estaba en el universo principal y se declara cuál versión queda vigente. **No se
borra en silencio el archivo fallido ni se mezclan sus filas con la versión corregida.**

## 9. Solapamiento entre queries

Para cada par se calcula intersección, unión, índice de Jaccard y cobertura de cada uno en el
otro. Alta cobertura de B en A significa que B es un corte de A. Baja cobertura con propósito
distinto significa que B puede ser referencia o contexto. Competidores distintos no se unen ni se
suman sin una llave de entidad.

Los queries solapados sirven para leer capas. No sirven para inflar el tamaño de la conversación.

**Los roles se confirman después del traslape, no antes.** Si una query queda contenida en 90% o
más dentro de otra, se reasignan los roles y se declara en el registro. En un caso, la query
diseñada como universo principal estaba contenida 96% en otra: el universo pasó a ser la otra.

## 10. Llave canónica y deduplicación

El identificador del proveedor no siempre es único. Orden de preferencia: identificador estable
si pasa la prueba de colisiones, llave compuesta de fuente, liga, fecha, tipo y texto, o un hash
estable de esa llave compuesta.

Normalización permitida para la llave: decodificar entidades HTML, colapsar espacios, normalizar
Unicode, convertir la fecha a ISO y bajar dominio y tipo a minúsculas.

La limpieza genera campos nuevos. **No reescribe la evidencia original.** Se conservan siempre el
texto, el título, el contexto, el identificador y la liga en su forma cruda.

## 11. Unidad de análisis

Una fila no siempre significa lo mismo.

| Unidad | Qué permite afirmar |
|---|---|
| Mención | Volumen de registros |
| Publicación raíz | Agenda o marco emitido |
| Comentario | Lenguaje de aprobación, tensión o experiencia |
| Hilo | Dinámica conversacional y contexto |
| Autor | Concentración, solo con buena cobertura del campo |
| Reach | Distribución posible, nunca personas únicas |
| Interacción | Resonancia o actividad, nunca apoyo |

Nunca se dice personas si solo se contaron menciones. Nunca se presenta reach como cambio de
opinión.

**Cuando el cliente pide el alcance, se lee como concentración y contra las interacciones.** Se
muestra por frente o por query, **nunca sumado entre queries que se traslapan**, con su concentración
(en un caso, 82% en medios e instituciones y 37% en el 1% de las menciones) y al lado de las
interacciones: los medios tenían 88% del alcance potencial de un frente, pero las cuentas
individuales de menos de 100 mil seguidores atrajeron 56% de las interacciones en TikTok. Esa
diferencia es el hallazgo, no el total.

## 12. Texto propio y contexto

Se separan al menos tres campos: el texto escrito en esa mención, el contexto heredado de la
publicación, y el texto completo. El texto propio se usa para codificar reacción, dirección e
intención. El texto completo, para pertinencia y búsqueda temática. El contexto, para leer el
hilo y atribuir la reacción.

Un comentario no se clasifica como positivo o negativo porque la publicación original contenga
esas palabras.

**Una marca heredada cuenta para presencia, no para tono** (decidido el 29 nov 2026). Un comentario
que no nombra una marca pero responde a un post que sí la nombra ("yo ya no compro eso" bajo una nota
sobre la marca X) hereda la marca del padre. Cuenta en la presencia de la marca, porque la marca
estuvo en esa conversación, y en sus temas; se guarda en su propio campo (`marca_heredada`), nunca
mezclado con las marcas del texto propio. No cuenta para su tono ni su dirección: no se sabe si
"eso" es la marca o la categoría. En un caso, ocho codificadores chocaron igual en estos comentarios hasta que se separó
en la agregación.

**La voz institucional se separa de la ciudadana antes de codificar dirección.** Es el gate C
aplicado al emisor, no al sujeto. Cualquier corpus con una cuenta oficial activa, de gobierno, de
marca o de institución, trae boletines escritos en vocabulario de logro que un clasificador lee
como aprobación. En un caso real, codificar todas las menciones hacía que los comunicados del
ayuntamiento contaran como opinión ciudadana a favor. La dirección se codificó solo sobre
comentarios, y la voz institucional se reportó aparte como narrativa emitida.

**Antes de medir postura hacia una persona pública, se separan las campañas y el eco de su página.**
De 8,021 comentarios que nombraban a una gobernadora, 2,272 traían hashtag de campaña y 2,762
vivían en su propia página o en las del gobierno. Mezclados, el temor era de 10%; en medios
independientes, de 28%. Sin el corte, el estudio habría dicho lo contrario de lo que pasaba. El
procedimiento:

1. marcar los hashtags de elogio y los textos repetidos cinco veces o más;
2. separar los comentarios en páginas propias de los de páginas independientes;
3. medir la postura solo en la conversación independiente, y reportar las otras dos aparte, con su
   propia postura: el eco también es un hallazgo.

El detector por hashtag es un piso: el elogio sin hashtag no se ve, y eso se escribe.

**Voz, emitido y comercio son tres capas, y su comparación es un hallazgo.** Antes de analizar se
separa la voz del público de lo que emiten medios, clubes y marcas, y de lo que publica el comercio
(bares, tiendas, revendedores). El análisis cuantitativo es solo voz; la galería puede mezclarlas a
propósito. **En un ranking de marcas, la precisión se mide por actor**, no solo por pertinencia: en
la voz de temporada de una marca masiva, vendedores y afiliados pueden ser casi todo, y esa parte
sale del ranking de dominio (`METHODOLOGY.md` §4.9). **La conversación de servicio al cliente**
(comentarios bajo los posts propios de una marca, respuestas de su cuenta de soporte) se lee aparte:
dice cómo atiende la marca, no su reputación, y una marca con mucha atención en sus posts se vería
peor que las demás (`MULTIBRAND.md` §2). **Cuando las capas tienen largos distintos, el
vocabulario se compara por cada 10,000 palabras, no por cada 1,000 menciones**: un artículo es
mucho más largo que un comentario, y por mención los medios parecían decir todo más que la gente. Por palabras, la voz decía un término de la
protesta 5 veces más que los medios. Comparar el vocabulario de cada capa dio el insight más fuerte de un
estudio: por cada cerveza que menciona un fan, un bar menciona unas 300, y con el banter pasa al
revés. Los fans cuentan la noche como rivalidad; las marcas y los bares la venden como cerveza.

## 13. Muestreo antes de etiquetar

Antes de escribir una sola regla se lee una muestra que preserve variedad: publicaciones con más
interacción, hilos con más respuestas, muestra aleatoria reproducible, muestra estratificada por
canal y por mes, cada tipo de contenido por separado, casos de cada sentimiento del proveedor,
coincidencias de ancla y de ruido, y casos cercanos al límite de cada regla.

El top de engagement descubre agenda. La muestra aleatoria descubre frecuencia. Ninguna sustituye
a la otra.

## 14. Taxonomía

Dos movimientos a la vez. La taxonomía conocida sale de la pregunta de investigación. El
descubrimiento emergente sale de la muestra: se leen ejemplos diversos, se escribe una definición
operativa por tema, se guardan ejemplos positivos y negativos, se crean las reglas, se revisan
los falsos positivos, se iteran nombres y límites, y se congela una versión.

La taxonomía es un artefacto versionado, no una lista informal de palabras.

## 15. Doble codificación

**Dirección y tema no comparten palabras.** La dirección se lee con palabras de postura y emoción,
nunca de tema. En un caso, "paz", "inseguridad" y "corrupto" estaban a la vez en un tema y en el
diccionario de temor, y fabricaban la dirección de su propio tema: uno salía con 82% de temor, y con
diccionarios disjuntos bajó a 63%. Antes de congelar, una comprobación automática: la intersección
entre el diccionario de dirección y cada diccionario de tema tiene que estar vacía.

**La dirección necesita blanco.** Empujar y frenar presuponen un sujeto hacia el que se empuja o
del que se aleja. En un corpus de terreno, donde conviven varios actores, una queja puede ser
contra otro, y contarla como barrier del sujeto mide otra cosa. Se exige que el blanco esté
nombrado en el texto propio para asignar dirección; si no lo está, la mención queda sin dirección,
no se reparte por defecto. Vale para las seis metodologías.

**Cuatro aclaraciones que todo libro de códigos hereda** (de un piloto doble a ciegas):
- **La dirección sale de razones evaluadas, no solo de la emoción.** Un hecho evaluado ("el sueldo es
  bajo", "no pagan las horas extra") es razón suficiente; el tema solo ("habla de propinas") nunca.
- **Una denuncia cuenta si nombra al responsable** (el empleador, la marca, el sindicato). Sin
  responsable, queda sin dirección con su tema.
- **Una queja contra los clientes o contra otros usuarios queda sin dirección**, salvo que diga que
  eso vuelve indeseable el trabajo o el producto.
- **Persona contra otra voz, por experiencia propia reclamada:** "los que trabajamos ahí", "yo fui
  mesero" es persona; quien habla de ellos en tercera persona, sin experiencia propia, es otra voz.

El patrón es agnóstico a la metodología: **cada expresión se clasifica en dos ejes independientes,
los ejes no se suman entre sí, y se etiqueta después de ingerir, nunca dentro del query.** En
Triggers y Barriers los ejes son dirección y capa. En Journey Friction Mapping son el momento del
recorrido y el tipo de fricción. Cambian los nombres, no las reglas.

El criterio y el permiso para actuar viven en `METHODOLOGY.md`. La ejecución, con T&B de ejemplo:

- **Dirección.** Trigger, barrier, mixta o sin señal. Sin señal no significa neutralidad real,
  significa que la regla no encontró evidencia suficiente.
- **Capa.** Psicológica, personal, social o cultural. Una mención puede ocupar varias capas, por
  eso los conteos por capa se traslapan y **no se suman como partes de un total**.
- El etiquetado asistido sirve para encontrar candidatos, dimensionar señales y construir muestras
  de revisión. Por sí solo no afirma percepción poblacional ni precisión estadística.
- Se etiqueta después de ingerir. **Nunca se buscan triggers o barriers dentro del query**, porque
  eso pre-decide la respuesta.

### Validación antes de publicar conteos

Muestra fija por etiqueta, con positivos, negativos y casos sin señal. Se revisa sarcasmo,
negación, cita y lenguaje figurado. Se miden falsos positivos y negativos, se ajustan las reglas y
se congela versión y fecha. Se registra la versión de taxonomía y de clasificador, el tamaño de la
muestra, la precisión por etiqueta, los modos de falla conocidos y quién revisó.

Se registra también la **cobertura**, que es distinta de la precisión y cambia cómo se lee todo lo
demás: cuántas menciones recibieron etiqueta. En un caso real, de 1,187 menciones 795 ubicaron un
momento y solo 202 articularon además un tipo de fricción. Un porcentaje sobre 202 no se presenta
como si fuera sobre 1,187.

**Guard contra el sesgo de una sola etiqueta.** Antes de congelar la taxonomía se compara la
amplitud de las reglas entre etiquetas. Si una tiene el doble de patrones que otra, la distribución
está hablando de tus reglas y no del corpus. Caso real: una versión daba 81% en una sola etiqueta,
justo el modo de falla que el playbook advertía. Las reglas estaban en 18 patrones contra 9.
Emparejadas, quedó 47% y 46%.

Sin validación formal, los conteos se llaman direccionales. Así, con esa palabra.

**El elogio por comparación se lee como queja.** “Donde nadie tiene señal, la marca sí”, “jamás
me ha fallado”, “me cambié y no he tenido problemas” están llenos de palabras negativas. Un
clasificador por reglas los manda a la queja. En un caso, las reglas daban menos de 1% de elogio;
leídas una por una las 2,266 menciones, el elogio real era 7%, y era justo el lado que la
comparación con el cliente necesitaba. Cuando el análisis compara valencias, la valencia se revisa
completa o con una muestra grande por clase antes de publicar cualquier reparto.

**En categorías de producto de uso, negar un defecto es elogio.** "No deja grasoso", "no deja
blanco" caían en la barrera de experiencia, y "cara" (rostro) caía en precio alto. Las reglas de
la primera versión acertaban entre 0 y 7 de cada 10 por etiqueta, y se reemplazaron por
clasificación asistida con lectura. Es el mismo modo de falla que el elogio por comparación.

### Si se usa un modelo generativo

Entra después del perfilado, para descubrimiento de temas, naming, clasificación asistida y
síntesis. No recibe el archivo completo para producir una respuesta sin estructura. Se envían
lotes con la llave estable, se exige salida estructurada por mención, se conservan modelo,
versión, prompt y fecha, se valida que regresó exactamente una respuesta por fila, se revisa una
muestra humana por etiqueta, y las menciones sin clasificar se quedan sin clasificar en lugar de
inventarles categoría. Los conteos salen de la tabla resultante, nunca del texto de síntesis.

**Si un modelo barato tamiza dentro/fuera antes de codificar, se mide su recall.** Unas 150
menciones que el tamizado dejó fuera, repartidas por marca o estrato, se codifican a ciegas con el
modelo de la codificación. El criterio se fija antes de medir (menos de 5% de "dentro" escondido en
"fuera") y no se mueve al ver el dato. Si falla, el prompt del tamizado suma como ejemplos los casos
que se le escaparon, se retamiza solo lo de fuera y se mide un recall nuevo con menciones que no se
repiten. En un caso la primera vuelta no pasó y la segunda sí, y lo rescatado cambió el reparto por
momento.

**Sin llave de API, con agentes.** Un estudio etiquetó 5,046 menciones con 36 agentes, en olas de 8
y lotes de 150, más un piloto doble a ciegas de 300. Lo que funcionó y lo que falló:
- Cada agente trabaja en su propia carpeta temporal. Dos lotes compartieron un ayudante temporal y uno
  se reescribió.
- Un validador de una línea por id al cerrar cada lote, y después de cada ola una muestra de texto
  contra glosa, para ver que la etiqueta corresponde a esa mención.
- El kappa entre dos agentes del mismo modelo se declara como **consistencia del libro de códigos**, no
  como acuerdo entre personas, y vive en el registro. **Nunca va al deck del cliente**, ni con su nombre
  ni parafraseado (decidido el 29 nov 2026): el cliente lee lo que se encontró, no cómo se controló
  la lectura. `leak-check.py` busca la palabra.

## 16. Verbatims

Son evidencia, no decoración. Texto real y legible, liga conservada, fecha y canal, hilo
disponible cuando el contexto cambia el sentido, pertinencia clara al hallazgo, sin duplicados
textuales, sin datos personales innecesarios y sin corregir ortografía ni tono.

**Las citas se congelan por texto, no por posición.** Se guardan por fragmento literal o por id,
nunca por su lugar en una lista que se regenera. En un caso, al recodificar se regeneró la bolsa de
candidatos, la selección por índice tomó citas distintas y una cita sobre otra política quedó
debajo de un título sobre la gobernadora. El script que congela busca el fragmento en el corpus y
falla si no lo encuentra.

Un score puede ordenar candidatos combinando reglas activadas, claridad de la dirección, longitud
legible y diversidad de canal, fecha e hilo. **El score ordena. Una persona verifica la cita en su
fuente antes de que entre a una slide.**

**Cómo se verifica, por plataforma** (para elegir citas verificables desde el principio y no
reemplazarlas al final): en X, por el título de la página del post, que trae el texto; en foros y
medios, por el texto en la página. Reddit bloquea al navegador y responde 403 a su JSON, y los
comentarios de TikTok y de Facebook no se pueden ubicar desde su liga: en un estudio cuatro citas
salieron por eso. Si no se puede verificar, no entra.

## 17. Tiempo, picos y eventos

Se construye una serie diaria sobre el periodo cerrado, conservando menciones totales, por tema,
canales participantes e hilos dominantes.

Para leer un pico: identificar fecha y magnitud, localizar los hilos y publicaciones raíz
dominantes, leer los comentarios del hilo, nombrar el evento con evidencia, verificar
externamente si se va a presentar como hecho, y separar el acontecimiento de la reacción que
generó.

Un pico no se nombra por palabras frecuentes. Puede ser una publicación replicada o una
coincidencia territorial.

**Antes de leer un pico o un valle, se descarta un hueco de recolección:** la serie diaria por red se
compara con la de otro proyecto de la cuenta en las mismas fechas. En un caso, una red dejó de
recolectar varios días antes de una fecha comercial, y el valle no era de la conversación.

## 18. Rol de los canales

La distribución responde dónde. El rol responde para qué funciona ese canal en esta conversación:
masa y reacción, breaking news, tutoriales y decisión, queja, investigación, comunidades
especializadas. El rol se demuestra con verbatims de ese canal, no se asigna por estereotipo de
plataforma.

Esta lectura alimenta la slide de canales, que es parte de la secuencia canónica en `LAYOUTS.md`.

**Todos los canales en la misma base.** Ningún canal va como "fuente aparte" con su propio conteo y
sin análisis: si se agrega uno, se codifica con las mismas reglas y entra al análisis completo. En
la slide de canales, **una sola métrica por canal y orden por tamaño**; cuando el cliente pidió
quitar el resto, quedó más clara.

**Una matriz canal por motivo responde qué hacer y dónde.** La matriz es la evidencia; la columna
que dice qué hacer en cada plataforma es lo que el equipo creativo usa. Las redes van con su icono,
sin repetir el nombre.

**Las interacciones son una capa aparte del volumen, y la diferencia es un hallazgo.** El volumen
dice de qué se habla; las interacciones dicen a qué se reacciona. En un caso, "hablan del rival y
reaccionan a lo suyo" salió exactamente de comparar las dos, y fue el insight más fuerte del
estudio. Se reportan juntas, nunca sumadas.

**Comparación entre regiones de un mismo mercado.** Cuatro reglas, de un estudio estatal:
- una query por región, todas con las mismas ventanas;
- la región se asigna después de ingerir, no por la query, porque las regionales se traslapan entre
  sí (notas que enumeran ciudades);
- una escala de alerta con umbrales declarados;
- el volumen normalizado por población, porque una región escribe muchas veces menos que otra por
  habitante. Se lee direccional cuando los medios con comentarios abiertos se concentran en una
  ciudad.

La región es "conversación anclada en", nunca residencia.

**Junto a cada cifra por partido, por día o por hora, va el total del corpus.** Una cifra por
evento sin su total no se entiende.

**Un patrón de palabras no se reporta sin leer su muestra.** Un patrón de "amistad" dio 145
coincidencias y solo una de cada cuatro hablaba de amistad. Se reporta lo que se validó leyendo,
con la proporción a la vista.

## 18.5 Cruce con un indicador del cliente

Cuando la conversación se compara con un indicador que el cliente ya mide (NPS, satisfacción,
razones de abandono), el indicador manda en tres cosas.

- **El alcance.** Antes de escuchar se confirma qué cubre el indicador: qué producto, qué
  población, qué periodo. En un caso el NPS era solo de la línea móvil y el primer corte mezcló
  menciones de hogar; el cliente encontró un porcentaje cruzado contra una categoría que su
  encuesta no tiene y preguntó de dónde salía. Lo que no cabe en el alcance se excluye, y lo que
  no se puede atribuir va a un balde **ambiguo**, fuera del cruce, con su volumen y una línea de
  sensibilidad en `.foot`: cuánto cambiaría la cifra si se sumara.
- **La taxonomía.** Se compara contra las categorías del cliente con sus nombres, no contra las
  nuestras. Si un driver de la conversación no existe en esa categoría del indicador, primero se
  busca en las demás: lo que parecía un punto ciego (la posventa dentro de las quejas de red) el
  cliente lo medía en otra categoría. Eso es un **cruce entre categorías**, no un punto ciego, y
  se reporta como hallazgo: qué parte de las quejas de una categoría también reclama otra. En ese
  caso, una de cada cuatro quejas de red arrastraba atención, cobros o plan.
- **Las columnas.** Si el indicador separa razones para recomendar, para mejorar y para no
  recomendar, cada categoría es un espectro y se compara columna contra columna. Comparar solo las
  quejas es sesgo de confirmación: el tema dominante domina todas las columnas, así que “coinciden
  en la queja” no prueba nada. Dentro de cada columna se mide participación (de las menciones que
  desmotivan, qué parte habla de cada driver), igual que las razones codificadas. La dirección se
  resume como **inclinación**: peso en la columna positiva menos peso en la negativa, en puntos,
  calculada igual en las dos fuentes. Así no importa que la conversación sea mayoritariamente
  queja: no se compara cuánto se elogia, sino de qué se habla.

Además se reporta cuántas **personas distintas** hay detrás de las menciones del núcleo. Si el
reparto por persona da casi lo mismo que por mención, se dice: la conversación no depende de pocos
autores. Y lo que la conversación no mide bien se dice en la slide: en ese caso internet y
llamadas se reclamaban como “sin señal” y quedaban subrepresentados, así que para esos dos drivers
la referencia era la encuesta. **No se afirma que la conversación predice el indicador.** Lo que sí
se puede mostrar es el evento en el mismo mes y el porqué.

## 18.6 Pesos y base por celda

Cuando la muestra lleva pesos de diseño (por marca, por red, por estrato), la n cruda engaña.

- **Cada celda lleva su n efectiva de Kish**, `n_eff = (Σw)² / Σw²`, y el peso de su mención más
  pesada. Un porcentaje se muestra solo si la n cruda y la n_eff llegan a 20 (§25); si no, va como
  lectura cualitativa o direccional. Una celda donde una sola mención pesa más de 10% se marca, y no
  sostiene un titular.
- **Por grupo de marcas** (modelo de negocio, segmento), dos ponderaciones: el universo, donde cada
  marca pesa por su voz ("lo que dice la conversación"), y una marca, un voto ("lo que hace el
  modelo"). Si el contraste se sostiene con las dos, es estructural y va al deck; si se invierte, no
  hay hallazgo de grupo, solo de marcas. Las dos van al registro, y cada gráfica usa una sola.
- Nunca se cambia de ponderación para que una celda pase la base.

La n decide qué se muestra; no se escribe en la slide (§25). Lo propio de un multimarca, en
`MULTIBRAND.md` §3.

## 19. Contratos de salida

| Archivo | Contiene |
|---|---|
| `corpus_manifest.json` | Archivos, queries, periodos, roles, versiones y totales de plataforma |
| `corpus_profile.json` | Cobertura, composición, faltantes, pertinencia, ruido, duplicados, hilos y solapamiento |
| `coded_mentions.csv` | Llave, identificador crudo, fecha, fuente, tipo, liga, hilo, texto propio, contexto, banderas de pertinencia y ruido, temas, dirección, capas, elegibilidad de cita y versión del clasificador |
| `events.json` | Serie temporal, picos, publicaciones raíz, temas y evidencia de verificación |
| `verbatims.csv` | Texto, hallazgo, dirección, capa, fecha, canal, hilo, liga y estado de verificación |
| `PROVENANCE_AND_CHANGELOG.md` | Ver `templates/` |

## 20. Jerarquía de evidencia

| Nivel | Qué es | Cómo se escribe en la slide |
|---|---|---|
| Exacto | Conteo reconciliado con definición estable | Se afirma |
| Verificado | Evento o cita revisados en su fuente | Se afirma |
| Proxy de alta confianza | Regla con pocos falsos positivos conocidos | Se afirma con su alcance |
| Direccional | Clasificación asistida sin validación completa | Sugiere, apunta, se lee como tendencia |
| Exploratorio | Patrón que necesita nueva muestra | Se nombra como hipótesis |

El lenguaje del entregable respeta este nivel. No se escribe demuestra cuando la evidencia
sugiere.

## 21. Gates de calidad

Un entregable no pasa a deck mientras falle un gate que afecte su conclusión principal.

- **A. Integridad.** Los archivos crudos intactos, el parser leyó todas las filas, no hay fechas
  inválidas sin explicar, el periodo cerrado está documentado.
- **B. Reconciliación.** El total del tablero tiene definición, la diferencia contra el archivo
  está explicada, las fuentes omitidas están identificadas. **Escala con el corpus:** es control
  obligatorio en corridas del orden de millones, donde el recorte de la exportación cambia el
  tamaño de la conversación. En corridas de cientos de miles o menos puede no correrse, por
  decisión explícita, y entonces se declara en la slide de método como no corrido. Lo que nunca se
  hace, se corra o no: presentar el volumen del archivo como el total de la conversación.
- **C. Pertinencia.** Anclas de sujeto y de mercado suficientes, ruido conocido cuantificado,
  versiones defectuosas retiradas del análisis. Y el corte que más cambia un resultado: **el sujeto
  tiene que aparecer en el texto propio**, no en el contexto heredado. Las filas que solo lo tienen
  en el contexto se cuentan y se reportan aparte, nunca se mezclan. En un caso real este gate movió
  el corpus de 23,701 a 1,187 y le cambió el signo al titular: sin él, agosto contra julio era una
  caída de 59%; con él, una subida de 4%.
- **D. Relaciones.** Solapamiento medido, cortes temáticos no sumados, contexto y percepción
  separados.
- **E. Codificación.** Texto propio y contexto separados, reglas versionadas, traslape declarado,
  casos ambiguos conservados.
- **F. Verbatims.** Cada cita con liga, fecha y canal, hilo leído cuando afecta el significado,
  ninguna cita inventada ni corregida.
- **G. Afirmaciones.** Menciones no son personas, reach no es apoyo, país incompleto no es
  residencia, sentimiento automático no es percepción final.

## 22. Fallas comunes

| Falla | Consecuencia | Corrección |
|---|---|---|
| Cargar todo el archivo en memoria | Bloqueo o truncamiento silencioso | Iterar con acumuladores |
| Tomar el día de exportación como día completo | Pico o caída falsos | Definir el cierre del periodo |
| Sumar queries temáticos | Volumen inflado | Medir intersecciones y asignar roles |
| Deduplicar solo por identificador | Pérdida o mezcla de registros | Llave compuesta estable |
| Clasificar un comentario con texto heredado | Polaridad contaminada | Separar texto propio y contexto |
| Tomar el neutral automático como neutral real | Se pierde el sarcasmo y la crítica | Leer contenido y validar reglas |
| Seleccionar solo posts virales | Agenda confundida con frecuencia | Combinar top, aleatoria y estratos |
| Citar sin hilo | Sentido incompleto | Recuperar publicación raíz y respuestas |
| Convertir multilabel en porcentajes sumables | Lectura matemática falsa | Declarar traslape y denominador |
| Ocultar el ruido eliminado | Falsa sensación de cobertura | Publicar exclusiones y su volumen |
| Comparar solo la columna negativa contra el indicador | Convergencia fabricada por el tema dominante | Comparar las tres columnas y la inclinación |
| Cruzar fuera del alcance del indicador | Cifras que el cliente no reconoce | Confirmar producto y población; ambiguas fuera con sensibilidad |
| Incluir sin país ni señal en una marca multipaís | Contaminación de otro mercado | Resolver por cuenta padre y señales; leer o excluir |

## 23. Checklist operativo

**Antes del ETL.** Pregunta cerrada, decisión definida, archivos y queries inventariados, roles
asignados, periodo comparable cerrado, totales del tablero disponibles.

**Durante el perfilado.** Lectura en streaming, esquema y codificación confirmados, faltantes
medidos, colisiones revisadas, fuentes conciliadas, anclas y ruido cuantificados, solapamiento
calculado.

**Durante el análisis.** Publicaciones y comentarios separados, hilos reconstruidos, muestra
diversa leída, taxonomía versionada, reglas documentadas, casos ambiguos conservados, verbatims
verificados, eventos nombrados con evidencia.

**Antes de publicar.** Denominadores definidos, conteos sumables distinguidos de los que no lo
son, sentimiento y reach limitados a su función real, fuentes y filtros registrados, changelog
actualizado, y el hallazgo rector regresando a evidencia real.

## 24. Definition of done

El procesamiento está terminado cuando otra persona puede responder qué archivos entraron, qué
periodo se analizó, qué filas se excluyeron y por qué, qué universo representa cada query, cómo se
resolvieron duplicados y colisiones, qué significa cada conteo, qué etiquetas se traslapan, cómo
regresar de un hallazgo a sus menciones, qué afirmaciones son exactas o direccionales, y cómo
volver a ejecutar el proceso sin reconstruir decisiones de memoria.

## 25. El corpus que se cobra, y cómo se presenta

Regla comercial: el estudio se cobra por el tamaño de la conversación que mide. **El cliente ve una
sola cifra, la conversación recolectada**, arriba y con su etiqueta literal. **La cifra de menciones
analizadas no va, ni siquiera con su etiqueta**, y tampoco la muestra, su tamaño, las únicas, el
embudo, κ ni la n por tema: ni en el cuerpo, ni en el método, ni en un pie, ni en las notas del
orador. Los clientes leen esa cifra como debilidad y genera más dudas que respuestas (decidido el
29 nov 2026; el 7 dic 2026 se revocó la excepción de "dos cifras" del 4 dic). Se revisará cuando el
software analice todo el corpus.

**Cómo se calcula la conversación total:** la suma de menciones únicas de cada búsqueda, **desde la
versión sin `rawText:` de cada query** (los totales de la interfaz). La versión con `rawText:` es la
que se analiza; por eso cada query se corre en dos versiones (`METHODOLOGY.md` §1). Una mención que
aparece en dos búsquedas cuenta en las dos; una descarga repetida del mismo periodo no cuenta dos
veces. YouTube va aparte: la analítica del tablero no cuenta sus comentarios, y la vista de la query
sin `rawText:` los infla con los que entran por el título o la descripción del video. La base es la
analítica de la query sin `rawText:`, más YouTube medido sobre su texto propio (`SENTIONE.md` §4). La
primera búsqueda es la de la categoría completa (§2.6): sin ella, la cifra total sale chica aunque la
conversación no lo sea.

**Cómo se presenta:**
- **Arriba, la conversación total con su etiqueta literal**, en el panorama o la apertura:
  "104,486 menciones recolectadas sobre la categoría, nov 2025 a oct 2026". La etiqueta dice lo que
  es: si la búsqueda no filtró país (§2.7), no se llama "la conversación de <país>".
- **Las lecturas, en proporciones:** "6 de cada 10 personas que hablan de la categoría lo hacen
  desde el susto sanitario".
- **El pie dice en palabras sobre qué se leyó, sin cifra:** "Proporciones sobre la conversación de
  personas, sin medios, marcas ni otros países." Así nunca se afirma que se leyó todo.
- **No hay embudo de conteos en el deck, ni la cifra de la muestra en ninguna slide**, tampoco en el
  método ni en un pie. Un embudo que bajaba de 104 mil a 2 mil "genera más desconfianza que
  confianza". El método explica la limpieza en palabras.
- **Los límites de cobertura se dicen como límites de la plataforma, en una línea**, nunca como una
  debilidad del estudio: "la plataforma no da los comentarios de grupos cerrados".
- **La diferencia entre las dos versiones por red se calcula siempre** y queda en el registro. Entra
  al deck solo cuando explica un hallazgo, en palabras: "en TikTok, la gente comenta el video sin
  nombrar el tema", nunca con las dos cifras.

Lo que vive solo en `PROVENANCE_AND_CHANGELOG.md`: las menciones únicas, la base leída y sus n por
tema, el embudo completo, la diferencia por red, κ y la cobertura de la codificación. Si el cliente
pregunta cuántas se leyeron, se contesta en la llamada.

**Se comprueba en código, no en prosa.** El ETL escribe `work/corpus.json` (la forma está en
`templates/corpus.example.json`): por búsqueda, el contador de las dos versiones y su reparto por red,
las exportaciones con su versión, el embudo y la línea de la diferencia por red. `builders/check-corpus.py
work/corpus.json --deck index.html` falla si a una búsqueda le falta su versión total exportada, si las
recolectadas no son la suma de los totales, si el embudo no baja, si falta la línea por red, si el
deck no muestra el total recolectado o si muestra la cifra de la muestra. Sin `corpus.json`, el revisor
de cifras de `builders/leak-check.py` caza lo mismo en el texto del deck y en las notas: el vocabulario
de muestra y de análisis con su conteo, y, con `--collected`, cualquier conteo de menciones muy por
debajo del total. Si la versión total se lee por la API y no se exporta, la lectura fechada sale de
`__sentione.read()` (`SENTIONE.md` §4B). En un estudio de varios mercados cada búsqueda lleva
`market`, y el deck de cada mercado se revisa con `--market <código>` contra la suma de ese mercado. Esta sección ya pedía todo
eso y un V01 salió igual con 434 voces: el país se filtró en el texto propio y solo se exportó la versión con `rawText:`, contra
31.566 menciones en la total. Se rechazó; con la versión total y el país por la cuenta o el post padre
(§8), el V02 llegó a 2.695 voces.

Si el tema existe fuera del corpus (un evento global, una categoría en varios idiomas), el embudo
puede abrir con una **capa 0 de escala**: la conversación del tema en el mundo y en los idiomas del
estudio, leída por la API del tablero, junto a lo recolectado. Va como escala, nunca como total de un
país: la herramienta no da totales por país para redes. En un caso, 4.0 millones en el mundo contra
417 mil recolectadas.

Límites, que no se negocian:
- Nunca se afirma que cada post fue leído a mano, ni se escribe un número que no salga de los datos.
- Un porcentaje calculado sobre muy pocos casos (menos de 20, o n efectiva de Kish bajo 20 si la
  muestra lleva pesos, §18.6) no se muestra como porcentaje: el tema va como lectura cualitativa, con
  los subtemas en orden y sus citas.
- La mecánica completa (muestras, n, precisión) queda en el changelog interno del caso.

## 26. Varios mercados en un estudio

Salió de tres estudios de un mismo tema en tres países, con idiomas locales mezclados con inglés.

### 26.1 Queries

- **Un solo `AND` por query.** Para cruzar dos conceptos se corren dos queries.
- **La geografía va en la query.** Las anclas del país son su propia cláusula del único `AND`:
  selección, ligas, clubes, estadios, palabras locales. El filtro de país de la herramienta no sirve
  para redes (`METHODOLOGY.md` §1).
- **No se filtra por idioma.** Las lenguas locales salen etiquetadas como inglés u otra cosa. Se
  capturan con palabras locales en la query.
- **Una query por pregunta de negocio**, no una general. En el mercado chico así se pasó de unas
  cien menciones a varios miles. La excepción probada: cuando el filtro de idioma sí funciona
  (`METHODOLOGY.md` §1), una sola query universo con las anclas de todos los tópicos recupera lo
  mismo y da una sola definición por tópico; en un estudio de 45 tópicos evitó 45 pares de queries.
  Sin un filtro de idioma confiable, no aplica.
- **Se baja por momentos, no por volumen.** Si una exportación pasa del tope se parte por momento
  (torneo, eliminatorias, liga) y, dentro del momento, en tramos de menos de 100 mil filas (§7). Se
  revisa que el rango de fechas sea el acordado y cada archivo se verifica contra su contador.
- **Antes de bajar un pico raro, se pregunta si es ruido.** Un pico de tres meses era una liga de otro
  deporte y otro país con la misma sigla. Se corrigió la query con el nombre actual de la liga.

### 26.2 Siglas y palabras compartidas

Cada caso se detectó leyendo muestras de los picos: siglas que también nombran una liga de otro
deporte, un partido político o la federación de otro país; una palabra local que en el idioma del
país vecino significa otra cosa y trae su conversación; jugadores que juegan en Europa y traen prensa
de esos países; partidos internacionales que traen la prensa del rival.

La regla: **cada ancla ambigua lleva un gate de contexto**, se descarta la conversación en idiomas
europeos que no se hablan en el país, y las palabras locales cuentan como señal del país.

### 26.3 Spam y política

- **Spam masivo en comentarios de Facebook**: curanderos, préstamos, cripto y números de teléfono. En
  un mercado fueron decenas de miles de filas. El regex de spam va antes que todo lo demás.
- **Política bajo posts oficiales.** En un mercado, la mitad del corpus era discusión política bajo
  posts de jefes de Estado. Se excluye del análisis, no se cita, y en la codificación se marca como
  no relevante.

### 26.4 El contrato que funcionó

- Fuera: artículos, blogs y cuentas emisoras (clubes, medios, casas de apuestas, bots).
- El ancla del país en el texto propio o en su contexto; el término del tema, en el texto propio.
- Dedupe por id y por texto normalizado.
- Columnas de momento (la ventana del calendario), de marca sí o no, y del archivo de origen.
- Un segundo paso de idioma y ruido sobre la voz ya limpia, no sobre el crudo.
- Los exports de cientos de MB se leen en streaming, con `csv.field_size_limit` alto (§4).

### 26.5 Gotchas de herramienta

- En zsh, `set -- $var` no parte palabras como en bash.
- En Python 3.9, una f-string no acepta backslashes dentro de `{}`: se saca a una función.
