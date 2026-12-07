# Estudios de industria y multimarca

> Un estudio con varias marcas se decide en el plan, no al construir. Antes esto vivía disperso: la
> query por competidor en `METHODOLOGY.md` §1, los logos en `ICONS.md`, el color de marca en
> `CHARTS.md` §11 y las slides de un multimarca en `LAYOUTS.md`. Este archivo las ordena; cada regla
> de detalle sigue en su rulebook. Decidido el 7 dic 2026.

## 1. Tres tipos, se elige uno en el plan

| Tipo | Cuándo | Quién protagoniza | Color |
|---|---|---|---|
| **1. Industria sin marca cliente** | El cliente quiere entender la categoría, o es una agencia, un partner o un cliente final confidencial | Nadie. El cliente final, si lo hay, es un actor más | Color de marca por empresa; la postura va aparte |
| **2. Marca cliente dentro de un set** | El cliente se quiere ver frente a sus competidores | El cliente, en el acento | Cliente en teal y las demás en gris (`CHARTS.md` §11) |
| **3. Comparativo sin protagonista** | Un ranking o benchmark de marcas ajenas | Cada marca por igual | Cada marca en el color de su logo |

## 2. Alcance y queries

- **Antes de cerrar la query se mide cómo nombra la gente la categoría.** Una parte grande opina sin
  escribir el término de la industria; la query la tiene que alcanzar (`DATA.md` §2.7,
  `METHODOLOGY.md` §1).
- **La estructura:** una query por marca, una de categoría, y las marcas de referencia aparte. Las de
  referencia nunca entran a los totales del estudio.
- **Homónimos:** se lee la versión total antes de leer los totales. Cada `NOT` queda en
  `PROVENANCE_AND_CHANGELOG.md` con su conteo antes y después.
- **La presencia de una empresa se mide buscando por la empresa**, nunca con una muestra por puesto
  o por lugar (`DATA.md` §2.8).
- **La prensa que menciona la industria de paso** se etiqueta y se filtra, nunca se borra; por
  omisión se muestra solo lo que trata del tema (la relevancia es un filtro, como el país).
- **La conversación de servicio al cliente** (comentarios bajo los propios posts de una marca) se lee
  aparte: es otra cosa que la reputación de la marca (`DATA.md` §12).

## 3. Comparación

- **Se dice qué se mide: presencia o reputación.** No son lo mismo y el título no las mezcla.
- **El índice contra la media del set** marca "tema propio" cuando un tema es de una sola marca.
- **Por grupo o modelo de negocio**, se calculan dos ponderaciones: el universo y una marca, un voto.
  Al deck va solo lo que se sostiene con las dos (`DATA.md` §18.6).
- **Solo se compara lo comparable**: el mismo portal (`DATA.md` §2.8), el mismo mercado, búsquedas
  por millón de habitantes.
- **Un porcentaje va con n y n efectiva de Kish de 20 o más**, y sin una mención que pese más de 10%;
  lo que no llega va como "direccional" o como lectura cualitativa (`DATA.md` §18.6). La n se usa para decidir, no se escribe en la slide.
- **Un solo orden de marcas en todo el deck.**
- **La comparación se nombra**: cada marca con su cifra, nunca "el resto" agregado.

## 4. Forma

- **Tres familias de color que nunca se mezclan en una gráfica:** postura, categoría y marca. Los
  colores de marca que chocan se separan a mano, y la dirección (empuja, frena) nunca va en el color
  de una marca.
- **Logos:** la escalera de `ICONS.md` (regla 5), al mismo tamaño óptico, todos o ninguno por slide.
- **Si el brief pide comparar, la comparación es un capítulo propio**, temprano y visible en el
  índice.
- **Cada capítulo lleva el mismo bloque:** subportada, tablero, datos, lecturas y recomendaciones
  (`LAYOUTS.md`, "Paid or freebie" y "The study fragments"; la receta `study-xl`).
- **Las fichas van por grupo**, de 2 a 4 tarjetas por slide (`slides/brand-cards`), no una slide por
  marca con base pobre.
- **Ningún bloque se pinta vacío** (`LAYOUTS.md`, composition rules).

## 5. Quién es el cliente

- **Tipo 1.** No hay slide de "tu marca frente a". "A quién le toca" va por rol, no por empresa. El
  cliente final tiene el mismo trato y el mismo lugar en el orden que los demás, va en el `names.txt`
  y pasa `leak-check.py`. Un estudio de categoría no señala a una marca: si un dato lo hace, se avisa
  antes de entregarlo.
- **Tipo 2.** El cliente se compara nombrando a cada competidor con su cifra.
- **Tipo 3.** La marca que paga, si la hay, no recibe trato especial.
- **Co-branding o marca blanca:** `CANON.md` §5.8.

## 6. Malas prácticas que ya pasaron

- Leer el brief como techo y no como piso: un comparativo pagado salió con la mitad de slides de lo
  que pedía y se rechazó.
- Un alcance chico en un estudio pagado.
- Una ficha de slide completa por marca, con poca base.
- Chips de texto en lugar de logos, o logos en unas marcas y en otras no.
- Colores de postura usados para empresas o estados.
- Agregados que mezclan marcas de referencia o la query de categoría con las de marca.
- Dos estimadores o dos taxonomías bajo la misma etiqueta.
