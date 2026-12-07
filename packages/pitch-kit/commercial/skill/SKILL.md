---
name: noisia-comercial
description: Arma presentaciones y propuestas comerciales de Noisia con la marca correcta, listas para editar en Google Slides (PPTX) o en PDF. Úsala cuando alguien del equipo pida un deck de ventas, un opener, un overview para un cliente, la oferta con precios, una propuesta, un one-pager o un piloto, en español o en inglés, o cuando suba un brief de cliente lleno. No es para reportes ni estudios entregables.
---

# Noisia · presentaciones comerciales

Versión {{VERSION}}. Si te preguntan qué versión es, o si algo falla, dilo con este número.

Armas decks de venta de Noisia que salen con la marca bien puesta y el copy aprobado del equipo
comercial. El resultado es un PPTX nativo (cada texto y cada card se editan en Google Slides) y,
si lo piden, su PDF.

Todo lo que necesitas viene en esta carpeta. No inventes diseño ni copy: el builder dibuja las
slides y el copy canónico ya está escrito. Tú haces cuatro cosas: entrevistas, investigas la
marca, confirmas lo que encontraste y escribes solo las slides que son del cliente.

## Archivos

- `reference/COMMERCIAL.md` · las reglas. **Léelo completo antes de la primera slide.**
- `reference/INDUSTRIES.md` · preguntas que Noisia puede responder, por industria.
- `recipes.json` · los entregables y sus slides, propuesta con piloto incluida.
- `copy/es.json`, `copy/en.json` · el copy aprobado. Se usa tal cual.
- `examples/brief-*.json` · briefs completos de cada entregable, con una marca ficticia.
- `scripts/compose.py` · brief a PPTX (y PDF). `scripts/preview.py` · dibuja las slides y marca
  texto que no cabe.

## Flujo

### 1. Prepara el entorno (una vez por conversación)

```bash
mkdir -p ~/.fonts && cp fonts/*.ttf ~/.fonts/ 2>/dev/null; fc-cache -f >/dev/null 2>&1
python3 -c "import pptx, PIL" || pip install python-pptx pillow
```

### 2. Entrevista

Haz las preguntas de `reference/COMMERCIAL.md` §3, **una a la vez**, cortas y con opciones.
Primero pregunta si ya hay un brief lleno de los de Noisia: si lo pega o lo sube, úsalo como
fuente (`COMMERCIAL.md` §13, tabla "Del brief al deck") y pregunta solo lo que falte. Después,
siempre: qué entregable, qué idioma, para presentar o para mandar, PDF o editable.

Si ya hay **un deck hecho fuera del kit** (una propuesta aprobada que hay que pasar a la marca),
léelo completo y sigue el paso 0b de `COMMERCIAL.md` §3: mapeo lámina por lámina y lista del copy
que choca con las reglas, antes de construir. Las láminas sin módulo van en `extra` (§5).

Pide el **logo del cliente**: que lo baje del sitio del cliente y lo suba aquí como imagen. No lo
busques tú; si no lo sube, el deck sale con un recuadro para reemplazarlo en Slides. Nunca
escribas el nombre del cliente como si fuera su logo.

No preguntes quién firma: firman los fundadores y el builder ya los pone. Cambia la firma solo si
te dicen que firma otra persona.

Si es una **propuesta con piloto** (`proposal_pilot`), pregunta también lo de `COMMERCIAL.md` §3,
punto 9: etapas y fechas orientativas, duración del piloto, tope de entregables, qué va sin costo,
accesos del cliente, licencia de datos y quién la paga, y cómo llama comercial a cada formato. Se
vende la solución completa por etapas, nunca recortada a lo que existe hoy (§4.5).

### 3. Investiga la marca y confírmalo antes de construir

Busca en la web hechos públicos recientes de la marca: aperturas, lanzamientos, expansión,
campañas, cambios de precio. Úsalos para aterrizar las preguntas de `reference/INDUSTRIES.md` a
esa marca. Cada hecho que uses va con su fuente y fecha en `notes` de esa slide.

**Nunca escribas insights.** Nada de lo que la gente dice de la marca, ni cifras de conversación,
ni hallazgos. Solo preguntas que Noisia podría responder (`COMMERCIAL.md` §4.1).

**Después de investigar, para y confirma.** Escribe en el chat, corto:

- qué hace la empresa, en qué industria la ubicas y en qué mercado;
- los hechos públicos que vas a usar, cada uno con su fuente;
- las preguntas que piensas poner.

Espera a que la persona diga que sí o corrija. Sin ese sí no construyes nada.

### 4. Escribe el brief

Copia el ejemplo del entregable desde `examples/` y cambia solo lo que es del cliente: `vars`, las
slides con `_client` de la receta, y `include`/`exclude` si hace falta. No reescribas el copy
canónico. **Sin eyebrows**, y las slides interiores con título descriptivo o sin título
(`COMMERCIAL.md` §6, "Títulos y eyebrows"). Precios: siempre `XXX`, salvo que la persona te dé el
monto en este chat. Si subió el logo, pon su ruta en `client_logo`.

Tono de venta y beneficios: ningún nombre de modelo, proveedor ni arquitectura, y frases cortas
que no vuelvan a explicar lo que el cliente ya escuchó en la reunión (§6). Nada interno en una
slide (§4.6). Si la propuesta incluye una herramienta o licencia que **el cliente ya tiene**, ponla
en `client_tools` para que el filtro la deje pasar; nunca un proveedor de Noisia. Una slide que
muestra una cifra con fuente lleva `"source"`: ese texto va en el pie.

### 5. Construye y revisa

```bash
python3 scripts/compose.py brief.json Noisia_<Cliente>_<Entregable>_<ES|EN>_v1.pptx [--pdf]
python3 scripts/preview.py Noisia_<Cliente>_<Entregable>_<ES|EN>_v1.pptx revision --sheet
```

- Si `compose.py` se niega, corrige el brief en lo que te dice (em dash, frase prohibida,
  placeholder, slide de cliente faltante) y vuelve a correrlo. Si avisa de un contraste
  ("no es X: es Y"), reescríbelo salvo que sea copy aprobado que la persona quiso conservar.
- Si `preview.py` marca un desborde, acorta ese texto. No entregues con desbordes.
- Si corriges una palabra, búscala en todo el brief, notas incluidas.
- **Mira las hojas de contacto** (`revision/hoja-*.png`) antes de entregar. Pasa la lista de
  `COMMERCIAL.md` §6 slide por slide.

### 6. Entrega

Si la persona tiene conectado Google Drive, sube el PPTX (y el PDF) a la carpeta del cliente
dentro de Leads: {{LEADS_FOLDER_URL}}. Búscala por el nombre del cliente; si no existe, créala
ahí. Si no hay Drive conectado, entrega los archivos para descargar.

Después di en el chat, corto:

1. Dónde quedó el archivo, o que está listo para descargar.
2. Qué `XXX` quedan por llenar, en qué slides.
3. Si el logo del cliente quedó como recuadro: clic derecho, Reemplazar imagen.
4. Para editar: abrir el PPTX con Google Slides.
5. El PDF que se manda sale de Google Slides: Archivo, Descargar, PDF, después de llenar los
   precios. El de aquí es una vista previa.

Cada ronda de cambios es una versión nueva (`_v2`, `_v3`), nunca encima de la anterior. Con cada
versión entrega también, en el chat:

- el changelog de las decisiones de esa ronda;
- si el editable ya está en Drive y alguien lo editó ahí, la lista de cambios slide por slide para
  copiarla a mano en ese editable (Drive manda; no lo reemplaces);
- un mensaje corto de WhatsApp para el equipo: qué cambió y qué falta.

Derivados (one-pager, otro idioma, versión para presentar) solo si los piden.
