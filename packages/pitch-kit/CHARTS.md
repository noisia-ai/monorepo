# Charts · el estilo definitivo

> Hasta ahora esto se intuía leyendo decks. Aquí queda escrito. Todo lo de este archivo salió de
> decks entregados y revisados con cliente, no de preferencia: son las formas que sobrevivieron.
> Estructura y secuencia en `LAYOUTS.md`, palabras en `COPY_RULES.md`.

## La regla que ordena todo lo demás

**Un chart de Noisia se dibuja a mano en SVG, sin librerías.** No hay Chart.js, no hay D3, no hay
CDN. El renderer bloquea externos y el PDF tiene que salir igual sin red. Un chart es geometría y
la geometría se escribe.

Y la segunda, de la que se derivan casi todas: **el color sólido dice el dato, el degradado no
dice nada.**

## 1. Sin gradientes donde hay un valor

Ninguna forma que codifique una cifra lleva degradado. Barras, mitades de una barra de
sentimiento, rellenos de progreso, celdas de matriz: color plano.

| Uso | Color |
|---|---|
| Positivo, empuje, la marca | `#0d8a8a` |
| Negativo, fricción, tensión | `#d6492f` |
| Neutro o resto | `--surface-02` |
| Acento de dato destacado | `--teal` / `--coral` |

El engine ya viene plano. Si ves un `linear-gradient` en una barra, es código viejo.

**La única excepción, y es una sola:** el área bajo una curva puede llevar una rampa vertical de
alfa del mismo tono, de arriba transparente a abajo con cuerpo. No es decoración, es lo que deja
leer la curva sobre la retícula sin taparla.

```
0%   → stop-color #e2543c  stop-opacity .02
100% → stop-color #e2543c  stop-opacity .20
```

## 2. Barras

Anchas, esquinas **superiores** redondeadas, base recta, color sólido. La barra crece desde el eje
y la base tiene que verse apoyada, no flotando.

- Ancho: 70% del espacio de su categoría. Una barra flaca con mucho aire se lee como error.
- Radio superior: 8px a escala de canvas.
- Etiqueta del eje X debajo, 12px, `#6d6d6d`, peso 600.

```js
// esquinas superiores redondeadas, base recta
function barPath(x, y, w, h, r = 8) {
  r = Math.min(r, w / 2, h);
  return `M ${x},${y + h} L ${x},${y + r} Q ${x},${y} ${x + r},${y}` +
         ` L ${x + w - r},${y} Q ${x + w},${y} ${x + w},${y + r} L ${x + w},${y + h} Z`;
}
```

**Un rango es una barra y su banda, nada más.** La estimación va como barra sólida en el color de la
marca, y detrás una banda redondeada del mismo color al 20% que va del valor bajo al alto. Nunca
pista gris + banda + barra, que se leyó como tres tipos de líneas, y nunca líneas con topes en los
extremos, que se vieron feas. El rango se explica una vez en `.foot`. En el engine es `.rband`, con
`--c`, `--est`, `--lo` y `--hi` en línea.
## 3. Líneas

**Siempre curvadas. Nunca segmentos rectos.** Una serie en segmentos se ve como un gráfico de
sistema, no como una lectura. La suavización es bezier cúbica con los puntos de control en el
punto medio horizontal entre cada par:

```js
function smoothPath(pts) {
  let d = `M ${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], cx = (x0 + x1) / 2;
    d += ` C ${cx},${y0} ${cx},${y1} ${x1},${y1}`;
  }
  return d;
}
```

- Grosor: 2.6 en series múltiples, 3.2 cuando la curva es el sujeto de la slide.
- `stroke-linecap="round"`, `stroke-linejoin="round"`, `fill="none"`.
- Puntos: halo blanco de radio mayor y núcleo del color de la serie. Sobre retícula, el halo es lo
  que separa el punto de la línea de fondo.
- El radio del punto puede codificar volumen: `r = 7 + sqrt(n) * 0.48`. Si lo usas, dilo en la
  leyenda, porque un punto más grande sin explicación se lee como énfasis y no como tamaño.

**Sparklines.** Línea suavizada con un área clara debajo y sin puntos. El SVG escala pero nunca se
estira: `preserveAspectRatio="none"` está prohibido. Los meses de los extremos se anclan para que no
se corten, y un hueco de datos se dibuja como hueco, no como una línea que lo cruza. Valen también
en estudios: uno aprobado las usó en small multiples, una por marca y en el color de su logo.

**Serie semanal.** Va suavizada, y cada semana se dibuja en su punto medio, para que el pico caiga
dentro de la banda del evento que lo explica.

**Comparación de marcas.** Si la marca cliente está en el chart, todas en gris y ella en el color de
acento. El rojo para la marca cliente se leyó como error. Si no está, cada marca en el color de su
logo (§11).

**Día de la semana.** Mapa de calor de tema × día, cruzado con el calendario de eventos cuando lo hay
(`METHODOLOGY.md` §4.6).

## 4. Series por plataforma

Cada línea lleva **el color de su red**, no un color de paleta. El lector encuentra su canal por el
color antes de leer la leyenda.

| Plataforma | Trazo |
|---|---|
| Facebook | `#1877F2` |
| Instagram | `#E4405F` |
| X | `#000000` |
| YouTube | `#FF0000` |
| Reddit | `#FF4500` |
| TikTok | triple trazo, ver abajo |

**TikTok se dibuja como su logo:** la misma curva tres veces, cian `#25F4EE` desplazada
`translate(-2.6,-2.6)`, rojo `#FE2C55` desplazada `translate(2.6,2.6)`, y negra encima sin
desplazar. Es la aberración cromática de su marca y se reconoce al instante.

**El reparto por canal sale de la base total**, la conversación depurada (`DATA.md` §7), no del
corpus analizado. En un caso el corpus con texto propio dejaba a una red de video en una fracción de
su peso real, porque ahí lo que entra está en el video y los hashtags. Si una slide usa el corpus
analizado para el reparto, el título lo dice.

## 5. Ejes y retícula

- Retícula: líneas de 1px en `#ededed`. La línea del cero va punteada, `stroke-dasharray="6 6"`.
- Etiquetas del eje: 11 a 14px, `#8a8a8a` a `#aaa`, peso 600 o 700.
- La unidad se dice una vez, arriba a la izquierda del eje, en minúsculas y chiquita.

**Las fechas del eje se leen, no se decodifican.** "sep 25, oct, nov", con el año solo donde
cambia. Nunca `09.25` ni códigos de periodo. Y si arriba es malo, se dice con una flecha y una
palabra, "más quejas", dentro del área del chart: una etiqueta que se sale del viewBox pierde la
primera letra.

**Si una barra es carga y no volumen, se dice.** Una barra de "porcentaje de queja dentro del tema"
se lee como si cada fila fuera una queja entera. Una línea en `.foot` lo aclara, y el título no
puede tratar la carga como volumen.

**Si la métrica no es obvia, el eje se explica.** Esta es regla dura y salió de una corrección de
cliente. Un eje de sentimiento neto, de índice o de cualquier cosa compuesta lleva una línea en
`.foot` que diga qué es bueno y qué es malo:

> El eje es sentimiento neto: 0% significa tantos elogios como críticas, y cuanto más baja la
> curva, más se carga hacia la crítica.

## 6. Marcar los extremos

Cuando la lectura de la slide es un punto concreto de la serie, ese punto se marca y los demás no:

- **El peor:** círculo coral relleno, anillo blanco con borde coral de 2.5px, y un `!` blanco
  encima.
- **El mejor:** círculo teal relleno con el mismo anillo.
- **El resto:** color atenuado, `#e88f7c` sobre una curva coral.

La leyenda nombra los tres estados en humano: "sentimiento neto por momento", "punto de quiebre",
"el único tramo que levanta".

## 7. Dónde vive el título de un chart

En una slide donde el chart es el protagonista, el título grande estorba. La composición probada
es: eyebrow arriba a la izquierda, leyenda debajo, la explicación del eje en `.foot`, el chart
ocupando el ancho, y **el insight en una card blanca flotando arriba a la derecha**. El lector ve
la forma antes de leer la conclusión, que es el orden correcto.

**La card nunca va encima del dato.** Si flotando tapa el tramo que importa, el pico o el peor
mes, baja a una fila debajo del chart. En un caso tapaba justo los tres meses que sostenían el
título.

Si el chart es una prueba de apoyo y no el sujeto, entonces sí lleva título, y el título dice el
hallazgo como cualquier otro (`COPY_RULES.md`).

## 8. Las cifras no se teclean

Ningún número del chart, ni de la slide, se escribe a mano. Se calcula de la tabla codificada al
construir el deck. Un número tecleado sobrevive al corpus que lo contradice; uno calculado, no.
Ver `CANON.md` §6.

## 9. Matriz de dispersión

Una matriz que se ve dibujada no se cree. Salió de una corrección de cliente sobre la primera
matriz de convergencia: puntos bien puestos pero sin escala, una diagonal con la palabra
“coinciden” encima y un rótulo que decía “sin debate”. El lector no sabía si los puntos venían de
datos o de intuición.

- **Ejes con escala.** Marcas numéricas en los dos ejes, unidad dicha una vez, y cada eje nombra
  la métrica completa (“inclinación en el NPS · puntos”), no un sinónimo.
- **Cada punto lleva sus dos cifras** debajo del nombre: “NPS +21 · conversación −1”.
- **La diagonal es gris claro y punteada**, y si lleva texto es neutro: “misma inclinación en
  ambas”. Nada de “coinciden” encima, que se lee como conclusión.
- **Los cuadrantes se nombran en las esquinas**, en gris claro, con lo que significan: “motiva en
  la encuesta, no en digital”. Se deja una franja libre en el borde del rango para que esos
  rótulos nunca toquen un punto ni una marca del eje.
- **El tamaño del punto dice qué es** en `.foot` (menciones, peso en el indicador).
- **La fórmula va en `.foot`**, una línea: qué se resta de qué y por qué así.
- **Los rótulos de los puntos se colocan por código**, relativos al radio de cada burbuja (a la
  derecha, arriba o abajo), no con coordenadas tecleadas. En matrices de más de diez puntos se
  rotulan solo los del sujeto y los de mayor peso; el resto se lee por color en la leyenda.
- **El color separa lecturas, no series**: diverge, coinciden en lo negativo, coinciden en lo
  positivo. La leyenda a la derecha explica cada grupo en una frase.

**La gráfica protagonista tiene tamaño mínimo.** Si una matriz (o cualquier gráfica) es el visual
principal del estudio, ocupa el ancho del frame (unos 1,700 px de 1,920), sus rótulos van a 15 px o
más a escala del canvas, los cuadrantes van sombreados y nombrados con una línea de qué significan, y
los ejes se dicen en palabras ("crece más rápido que la conversación →"), además de su escala. Una de
1,450 px con rótulos de 13 px y los cuadrantes como texto gris en las esquinas regresó con "no se
entiende, está muy chiquita".

Si la matriz es el visual principal, la portada lleva su versión simple: cuadrada, a la derecha,
solo puntos, diagonal y dos o tres nombres.

## 11. El color de las marcas

**Cuando la marca cliente está en el chart**, va en el acento (teal, o el verde de la marca si así se
acordó) y **todas las demás en gris**. El rojo o coral es solo para freno, alerta o algo a lo que hay
que poner atención: nunca para una marca ni para un pico neutro. En un caso, la marca cliente salió
en rojo en una gráfica informativa y el usuario lo leyó como que algo estaba mal: "me haces que me
espante". Cuando cada marca necesita su color (varias líneas que se cruzan), se usa la paleta del
brand book de cada una, con el logo junto a la línea. De dónde sale cada logo, y qué hacer si falta, es
la escalera de `ICONS.md` (regla 5): todos los logos o ninguno en la misma gráfica.

**Cuando la marca cliente no está en el chart** (un benchmark de marcas ajenas), cada marca va en el
color de su logo, en barras, mapas de calor, sparklines y dispersión, con el logo junto a la fila o
al punto. Los logos negros se vuelven grises distintos entre sí, para que dos marcas negras no se
lean como una. Un benchmark de muchas marcas todo en gris no deja encontrar a ninguna; con el color
de cada logo se aprobó.

## 10. Semáforo de valencia

Cuando una métrica tiene tres columnas (recomendar, qué mejorar, no recomendar, o motiva, neutral,
desmotiva), el color es fijo en todo el deck: verde `#008f66` (`--positive`), ámbar `#c98a12` (`--amber`), coral `#e2543c` (`--coral`),
con sus fondos suaves para encabezados y chips. La inclinación de una fila se marca con un chip del
mismo código y un umbral declarado en `.foot`.

Una tabla que compara dos fuentes **agrupa por columna, no por fuente**: encabezado de color por
valencia y debajo el par NPS · conversación. La celda donde las fuentes divergen se resalta con
fondo amarillo suave y borde, y solo esa; si se resaltan todas, ninguna dice nada.

## 12. La gráfica llena su caja

Cada gráfica va en su propia caja, `<div class="cslot" data-slot="<nombre>">`, que el layout dimensiona
(el panel, la columna, `flex:1`), y el SVG se dibuja a ese tamaño. Un SVG con `viewBox` fijo dentro de
una caja de otra proporción queda chico y centrado, con aire alrededor: en un V01 rechazado las
gráficas no llenaban sus paneles.

`builders/qa-layout.py index.html --sizes work/layout_sizes.json` mide cada `.cslot` en Chrome y escribe
`{"<data-label>:<data-slot>": [ancho, alto]}`. El builder del caso hace una segunda pasada que lee ese
archivo y dibuja cada SVG con su `viewBox` igual a la caja. El mismo script falla si un SVG ocupa
menos del 85% del ancho o del alto de su `.cslot`.

## 13. El recorrido y el mapa por estado

`snippets.journey(stages)` dibuja la curva del recorrido a todo el ancho (`LAYOUTS.md`, journey):
el valor en cada punto con halo blanco, el punto más bajo con base firme marcado, la etapa de base
chica punteada y "direccional", y una mención real corta arriba de la etapa (si no cabe en tres
renglones, falla: se elige otra, nunca se corta). Debajo, una celda por etapa con su parte de la
conversación y su descripción, nunca un conteo de menciones. `snippets.journey_mini(stages,
highlight=i)` es la misma curva para la `.cslot` del tablero de un capítulo, con su etapa en una
banda teal suave; se dibuja al tamaño de la caja (§12).

`snippets.mx_map(valores)` pinta México por estado (Natural Earth, dominio público,
`assets/geo/mx-states.json`) en una escala secuencial teal: un estado sin dato queda gris claro,
porque sin dato no es cero, y un nombre que no está en el mapa falla. `labels` imprime la cifra de
los estados que se nombran en el título.

