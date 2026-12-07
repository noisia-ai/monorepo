#!/usr/bin/env python3
"""
build.py: arma el deck de muestra de los componentes de estudio desde `slides/`, con datos genéricos.

    python3 examples/study-demo/build.py <salida> [--cobrand] [--pdf]
    python3 builders/qa-study.py <salida>/index.html --pdf <salida>/deck.pdf

Es la prueba de que cada fragmento de estudio sale del kit tal cual: portada, índice, subportadas,
tablero con el recorrido chico, recorrido, lecturas (tres y cuatro), recomendaciones, fichas de
marca, mapa de calor, mapa por estado, dónde actuar, siguiente fase, conclusiones y el cierre claro.
Copia el engine, genera los fondos (gen-backgrounds.py) y las imágenes de capítulo (una abstracción
generada aquí, pasada por cover-fade.py), llena los {{PLACEHOLDER}} y escribe en <salida>/work lo
que qa-study.py necesita (PLAN.md, corpus.json, la fuente de las citas, qa.json).

Todo es de muestra: marcas "Marca A", cifras redondas, citas escritas para la muestra y ligas a
example.com. Nada sale de un caso. Con --cobrand el header lleva el lockup Partner × noisia con un
logo de relleno, y con --pdf se exporta con builders/build-pdf.mjs. Necesita Pillow.
"""
import argparse, importlib.util, json, math, os, random, re, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.abspath(os.path.join(HERE, "..", ".."))
B = os.path.join(KIT, "builders")


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(B, file))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


sn = load("snippets", "snippets.py")
gb = load("gen_backgrounds", "gen-backgrounds.py")
ICONS = json.load(open(os.path.join(KIT, "assets", "icons.json"), encoding="utf-8"))
X_MARK = (f'<span class="cc" style="width:18px;height:18px;border-radius:5px;background:#000">'
          f'<svg viewBox="0 0 24 24" style="width:10px;height:10px" fill="#fff"><path d="{ICONS["si"]["x"]}"/></svg></span>')
LANG = "es"

# --- sample data -------------------------------------------------------------------------------
STAGES = [
    {"name": "Descubrir", "value": 18, "share": "16%", "desc": "El video, la reseña y la liga del creador",
     "quote": "lo vi en un video y ya lo quiero"},
    {"name": "Comparar", "value": 12, "share": "21%", "desc": "Precio, cupones y si es original",
     "quote": "comparé tres tiendas antes de decidir"},
    {"name": "Pagar", "value": -46, "share": "14%", "desc": "La tarjeta, el cupón y la app que se cae",
     "quote": "la app se cerró justo al pagar"},
    {"name": "Esperar", "value": -38, "share": "19%", "desc": "El retraso, la guía y el repartidor"},
    {"name": "Recibir", "value": -4, "share": "15%", "desc": "Si llegó completo y como en la foto",
     "quote": "llegó antes de lo que decía"},
    {"name": "Devolver", "value": -58, "share": "11%", "desc": "El reembolso que no llega",
     "quote": "sigo esperando mi reembolso"},
    {"name": "Servicio", "value": -70, "share": "4%", "desc": "El bot y la línea sin persona", "directional": True},
]
CHAPTERS = [
    {"key": "recorrido", "num": "01", "lead": "El", "accent": "recorrido", "name": "El recorrido",
     "q": "¿En qué momento de la compra se gana y se pierde a la gente?"},
    {"key": "marcas", "num": "02", "lead": "Las", "accent": "marcas", "name": "Las marcas",
     "q": "¿Cómo construye y desgasta cada marca su imagen?"},
    {"key": "territorio", "num": "03", "lead": "El", "accent": "territorio", "name": "El territorio",
     "q": "¿Dónde se concentra la conversación y dónde actuar primero?"},
    {"key": "sigue", "num": "04", "lead": "Qué", "accent": "sigue", "name": "Qué sigue",
     "q": "¿Qué falta validar y qué mediría la siguiente fase?"},
]
BRANDS = [
    {"name": "Marca A", "color": "#008a8a", "total": "18,400", "where": "Pagar · 41%",
     "bars": [("Descubrir", 22), ("Pagar", 41), ("Esperar", 27), ("Devolver", 10)],
     "cause": ["cupón", "app"], "quote": "el cupón no aplicó y pagué completo"},
    {"name": "Marca B", "color": "#c98a12", "total": "11,900", "where": "Esperar · 48%",
     "bars": [("Descubrir", 14), ("Pagar", 19), ("Esperar", 48), ("Devolver", 19)],
     "cause": ["retraso", "repartidor"], "quote": "tres días tarde y sin aviso"},
    {"name": "Marca C", "color": "#e2543c", "total": "6,700", "where": "Devolver · 36%",
     "bars": [("Descubrir", 25), ("Pagar", 16), ("Esperar", 23), ("Devolver", 36)],
     "cause": ["reembolso"], "quote": "el reembolso tardó un mes"},
]
QUOTES = ["lo vi en un video y ya lo quiero", "comparé tres tiendas antes de decidir", "la app se cerró justo al pagar",
          "llegó antes de lo que decía", "sigo esperando mi reembolso", "el cupón no aplicó y pagué completo",
          "tres días tarde y sin aviso", "el reembolso tardó un mes", "me gusta que avisen cada paso del envío",
          "pedí talla mediana y llegó otra", "el precio cambió en el carrito", "nadie contesta en la línea",
          "la caja llegó abierta y sin nota", "volví a comprar porque llegó rápido", "el video mostraba otro color",
          "la oferta solo era con cupón"]
# the readings carry full sentences, as a real reading does (and none repeats elsewhere in the deck)
READ_QUOTES = ["en el anuncio decía 499 y en el carrito ya eran 612, con un cargo que nadie explica",
               "puse el código tal cual lo anunciaron y me dijo que no aplica para mi compra, qué chiste",
               "le di pagar, se cerró la app y no sé si me cobraron o no, ya no lo vuelvo a intentar",
               "me rechazaron la tarjeta sin decirme por qué y el banco dice que ellos no fueron",
               "cada vez que llego al pago aparece un costo nuevo, así ya no dan ganas de comprar",
               "el cupón vence hoy y la página no lo toma, llevo media hora intentando",
               "se quedó cargando en el último paso y luego me llegaron dos cargos iguales",
               "no me dejan pagar con otra tarjeta en la misma pantalla, tengo que empezar de cero",
               "el envío gratis desaparece justo cuando vas a pagar, para eso mejor ni lo anuncien",
               "copié el cupón del correo y la página dice que ya expiró aunque el correo es de hoy",
               "la app me sacó dos veces en el pago y a la tercera ya mejor compré en otra tienda",
               "el banco aprobó el cargo pero la tienda dice que fue rechazado, nadie se hace cargo",
               "pongo la dirección, pongo la tarjeta y al final el total es otro, así no se puede",
               "la promoción dice dos por uno pero en el carrito no se aplica sola, hay que pelear",
               "pagué, la pantalla se quedó en blanco y nunca me llegó la confirmación del pedido",
               "quise pagar a meses y la opción desapareció en el último paso sin ninguna explicación"]
TOTAL = 48200


def link(i):
    return f"https://example.com/publicacion/{1000 + i}"


def qmini(text, i, date="12 nov 2026"):
    return (f'<div class="qmini"><div class="qt">“{text}”</div><div class="mt">{X_MARK}<span>{date}</span>'
            f'{sn.cta(link(i), lang=LANG)}</div></div>')


# --- assembly ------------------------------------------------------------------------------------

def fragment(fid):
    cat = json.load(open(os.path.join(KIT, "slides", "catalog.json"), encoding="utf-8"))
    entry = next(s for s in cat["slides"] if s["id"] == fid)
    src = open(os.path.join(KIT, entry["file"]), encoding="utf-8").read()
    return src[src.index("<section"):]          # drop the fragment's header comment


def fill(src, values, icons=("spark",)):
    k = [0]

    def ic(_):
        name = icons[k[0] % len(icons)]
        k[0] += 1
        return ICONS["ic"][name]
    src = re.sub(r"<!-- iconoir inner paths, see ICONS.md -->", ic, src)
    src = src.replace("<!-- marca de la red -->", X_MARK)
    src = re.sub(r"<!--.*?-->", "", src, flags=re.S)
    for key, v in values.items():
        src = src.replace("{{" + key + "}}", str(v))
    left = sorted(set(re.findall(r"\{\{[A-Z0-9_]+\}\}", src)))
    if left:
        raise KeyError(f"placeholders sin llenar: {', '.join(left)}")
    return src


def auto_values(src, seed=7):
    """Generic values for the long, regular fragments (where-to-act)."""
    rnd = random.Random(seed)
    out = {}
    for key in sorted(set(re.findall(r"\{\{([A-Z0-9_]+)\}\}", src))):
        if key.endswith("_ALPHA"):
            out[key] = rnd.choice([".14", ".38", ".9"])
        elif key.endswith("_FG"):
            out[key] = "#0a0a0a"
        elif key.endswith("_RGB"):
            out[key] = "0,138,138"
        elif re.match(r"R\dC\d$", key) or re.search(r"(WEIGHT|PUSH|BRAKE|SHARE)_\d$|_SHARE$", key):
            out[key] = f"{rnd.randint(8, 46)}%"
        elif re.search(r"_BASE$", key):
            out[key] = "de la conversación"
        elif re.match(r"BRAND_\d$", key):
            out[key] = f"{rnd.randint(10, 40)}%"
        elif re.match(r"(LAYER|COL)_\d$", key):
            out[key] = ["Psicológica", "Personal", "Social", "Cultural"][int(key[-1]) - 1]
        elif re.match(r"NETWORK_\d$", key):
            out[key] = "X"
        elif re.match(r"TOPICS_\d$", key):
            out[key] = "Precio, envío y cupones"
        elif re.match(r"CAN_DO_\d$", key):
            out[key] = "Decir el costo total antes del carrito."
        elif re.match(r"Q\d$", key):
            out[key] = "¿Pesa más la promesa de entrega que el precio?"
        elif re.match(r"Q\d_SOCIAL$", key):
            out[key] = "La espera aparece en una de cada cinco menciones."
        elif re.match(r"Q\d_NOISIA$", key):
            out[key] = "Cuánto cambia la intención cuando se cumple la fecha."
    return out


def chapter_image(path, seed):
    """An abstract 3:2 scene for the demo, never a case image: soft blobs on a light ground."""
    from PIL import Image, ImageDraw, ImageFilter
    rnd = random.Random(seed)
    w, h = 1536, 1024
    img = Image.new("RGB", (w, h), (236, 241, 240))
    layer = Image.new("RGB", (w, h), (236, 241, 240))
    d = ImageDraw.Draw(layer)
    for _ in range(7):
        r = rnd.randint(140, 360)
        cx, cy = rnd.randint(w // 3, w), rnd.randint(0, h)
        col = rnd.choice([(0, 138, 138), (226, 84, 60), (201, 138, 18), (42, 43, 47), (102, 194, 194)])
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col)
    img = Image.blend(img, layer.filter(ImageFilter.GaussianBlur(90)), 0.8)
    img.save(path, quality=90)


def build(out, cobrand=False):
    os.makedirs(os.path.join(out, "assets", "illu"), exist_ok=True)
    os.makedirs(os.path.join(out, "work"), exist_ok=True)
    for f in ("noisia-tokens.css", "deck.css", "deck-components.css", "deck-stage.js"):
        shutil.copy(os.path.join(KIT, "engine", f), out)
    shutil.copy(os.path.join(KIT, "assets", "logo_norm.svg"), out)
    shutil.copy(os.path.join(KIT, "assets", "cover-illustration.png"), os.path.join(out, "assets"))
    for f in os.listdir(os.path.join(KIT, "assets", "illu")):
        shutil.copy(os.path.join(KIT, "assets", "illu", f), os.path.join(out, "assets", "illu"))
    partner = None
    if cobrand:
        partner = "Partner"
        with open(os.path.join(out, "assets", "partner-logo.svg"), "w", encoding="utf-8") as fh:
            fh.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 60"><rect x="0" y="6" width="48" height="48" rx="12" fill="#2a2b2f"/>'
                     '<text x="60" y="44" font-family="Arial, Helvetica, sans-serif" font-size="38" font-weight="800" fill="#2a2b2f">Partner</text></svg>')

    # chapter images through cover-fade (the sub-cover recipe: the copy box on the white side)
    for i, ch in enumerate(CHAPTERS):
        raw = os.path.join(out, "work", f"scene-{ch['key']}.jpg")
        chapter_image(raw, 11 + i)
        r = subprocess.run([sys.executable, os.path.join(B, "cover-fade.py"), raw, os.path.join(out, "assets", f"sub-{ch['key']}.jpg"),
                            "--from", "0.46", "--to", "0.78", "--copy", "110,180,870,960"], capture_output=True, text=True)
        if r.returncode:
            raise SystemExit(r.stdout + r.stderr)

    tm = sn.TermMap()
    for t, fam, ic in (("cupón", "neg", "percentage"), ("app", "neg", "phone"), ("retraso", "neg", "clock"),
                       ("repartidor", "neg", "delivery-truck"), ("reembolso", "neg", "wallet"),
                       ("Conversación", None, "chat-lines"), ("Búsquedas", None, "search"), ("Reseñas", None, "star")):
        tm.add(t, icon=ic, family=fam)
    conc_color = {"Conversación": "#00eeee", "Búsquedas": "#f2b544", "Reseñas": "#86b4f0"}

    # page numbers first: the order is fixed
    order = ["cover-study", "index",
             "subcover:0", "chapter-dashboard", "journey", "three-readings", "three-readings:4", "campaign-panel",
             "subcover:1", "brand-cards", "brand-cards:2",
             "subcover:2", "mx-map", "where-to-act",
             "subcover:3", "conclusions", "closing-light"]
    page = {name: i + 1 for i, name in enumerate(order)}
    total = len(order)
    pid = lambda name: f"p{page[name]:02d}"
    sub_of = {0: ["chapter-dashboard", "journey", "three-readings", "campaign-panel"],
              1: ["brand-cards", "brand-cards:2"], 2: ["mx-map", "where-to-act"],
              3: ["conclusions", "closing-light"]}
    titles = {"chapter-dashboard": "Tablero del capítulo", "journey": "El recorrido", "three-readings": "Qué significa",
              "campaign-panel": "Recomendaciones", "brand-cards": "Fichas por grupo", "brand-cards:2": "Fichas con base chica",
              "mx-map": "Por estado", "where-to-act": "Dónde actuar",
              "conclusions": "Conclusiones", "closing-light": "Cierre"}
    header_right = "México · 2026"

    slides = []
    for name in order:
        fid, _, var = name.partition(":")
        v = {"HEADER_RIGHT": header_right, "FOOTER_NN": f"{page[name]:02d}", "FOOTER_TOTAL": f"{total:02d}",
             "SLIDE_ID": pid(name), "FOOTNOTE": "Base: la conversación recolectada sobre la categoría, enero a noviembre de 2026."}
        icons = ("spark",)
        src_override = None
        if fid == "cover-study":
            v.update(EYEBROW="Estudio de muestra", QUESTION_LINE_1="¿Dónde se gana y", QUESTION_LINE_2="dónde se pierde",
                     ACCENT_WORD="la compra?", SUBHEAD="Un recorrido de la compra en línea, momento por momento, para mostrar los componentes del kit.",
                     SUBJECT="Compra en línea", MARKET="México", PERIOD="enero a noviembre de 2026")
        elif fid == "index":
            v.update(BG="bg-02.png", TITLE="Índice")
            for i, ch in enumerate(CHAPTERS, 1):
                sc = f"subcover:{i - 1}"
                v.update({f"CH{i}_ID": pid(sc), f"CH{i}_IMG": f"sub-{ch['key']}.jpg", f"CH{i}_PAGE": f"{page[sc]:02d}",
                          f"CH{i}_NAME": ch["name"], f"CH{i}_QUESTION": ch["q"]})
        elif fid == "subcover":
            c = int(var)
            ch = CHAPTERS[c]
            v.update(CHAPTER_NUMBER=ch["num"], CHAPTER_NAME=ch["name"], CHAPTER_IMAGE=f"sub-{ch['key']}.jpg",
                     NAME_LEAD=ch["lead"], NAME_ACCENT=ch["accent"], CHAPTER_QUESTION=ch["q"],
                     FIG_1=f"{TOTAL:,}", FIG_1_LABEL="menciones recolectadas sobre la categoría",
                     FIG_2="41%", FIG_2_LABEL="de lo que se dice del pago es una queja")
            src_override = fragment("subcover")
            for k in range(4):
                if k < len(sub_of[c]):
                    n = sub_of[c][k]
                    v.update({f"S{k + 1}_ID": pid(n), f"S{k + 1}_NAME": titles[n], f"S{k + 1}_PAGE": f"{page[n]:02d}"})
                else:   # a chapter with fewer slides drops the extra links
                    src_override = re.sub(r'\s*<a href="#\{\{S%d_ID\}\}">.*?</a>' % (k + 1), "", src_override)
        elif fid == "chapter-dashboard":
            v.update(TITLE="El pago concentra la queja: una de cada dos menciones del momento",
                     KPI_1_VALUE=f"{TOTAL:,}", KPI_1_LABEL="Menciones recolectadas", KPI_1_BASE="la categoría, once meses",
                     KPI_2_VALUE="−46", KPI_2_LABEL="Balance en el pago", KPI_2_BASE="positivo menos negativo",
                     KPI_3_VALUE="14%", KPI_3_LABEL="Parte del pago", KPI_3_BASE="de la conversación",
                     KPI_4_VALUE="X", KPI_4_LABEL="Red donde más se dice", KPI_4_BASE="seguida de video",
                     WHAT_IT_MEANS="El pago es el momento con más queja por mención: la promesa del precio se rompe en el último clic.",
                     LEVER="Mostrar el precio final y el cupón aplicado antes de pagar.",
                     TONE="Concreto y con cifras, sin promesas.", CARE="No prometer lo que la app no sostiene.")
            icons = ("chat-lines", "graph-down", "percentage", "position", "flash", "sound-high", "warning-triangle", "spark")
        elif fid == "journey":
            v.update(TITLE="El balance pasa de +18 al descubrir a −58 al devolver",
                     LEGEND_CURVE="balance por momento", LEGEND_POSITIVE="balance positivo", LEGEND_LOWEST="el punto más bajo",
                     LEGEND_DIRECTIONAL="base chica, direccional", HOW_TO_READ_LABEL="Cómo leer",
                     HOW_TO_READ="positivo menos negativo, en puntos; arriba de cada etapa, una mención de muestra",
                     CARD_TITLE="La compra cae en el pago", CARD_TEXT="El balance baja de +12 al comparar a −46 al pagar; el punto más bajo con base firme es devolver.",
                     JOURNEY=sn.journey(STAGES, height=420, share_label="de la conversación"))
            icons = ("graph-down", "spark")
        elif fid == "three-readings":
            n4 = var == "4"
            q0 = 8 if n4 else 0   # the four-reading slide quotes other posts: no quote repeats in a deck
            v.update(TITLE="En el pago desgasta lo que cambia entre el anuncio y el carrito")
            for r in range(1, 4):
                v.update({f"R{r}_FIGURE": ["34%", "21%", "12%"][r - 1], f"R{r}_BASE": BASES_R[r - 1],
                          f"R{r}_TITLE": TITLES_R[r - 1],
                          f"R{r}_MEANS": MEANS[r - 1],
                          f"R{r}_LAYER": "Personal", f"R{r}_LAYER_DESC": "lo que cuesta",
                          f"R{r}_QUOTE_1": READ_QUOTES[q0 + r - 1], f"R{r}_DATE_1": "3 oct 2026", f"R{r}_LINK_1": link(20 + q0 + r),
                          f"R{r}_QUOTE_2": READ_QUOTES[q0 + r + 3], f"R{r}_DATE_2": "18 sep 2026", f"R{r}_LINK_2": link(40 + q0 + r)})
            icons = ("coins", "percentage", "phone", "spark")
        elif fid == "campaign-panel":
            v.update(TITLE="Tres cosas que una marca puede hacer en el pago", ILLUSTRATION="conversation", KICKER="Recomendaciones",
                     CHAPTER_QUESTION="¿Cómo llegar al pago sin sorpresas?")
            for r in range(1, 4):
                v.update({f"REC_{r}_BIG": ["34%", "21%", "12%"][r - 1], f"REC_{r}_BIG_LABEL": ["de las quejas del pago nombran un precio que cambió", "de las quejas del pago nombran un cupón que no aplicó", "de las quejas del pago nombran una app que se cerró"][r - 1],
                          f"REC_{r}_ACTION": ["El precio final, antes", "El cupón, ya aplicado", "Un pago que no se cae"][r - 1],
                          f"REC_{r}_HOW": ["Mostrar el precio final desde el anuncio, con envío y cargos, y repetirlo igual en el carrito, sin cargos que aparezcan en el último paso.",
                                              "Aplicar el cupón por la gente desde la liga de la oferta y decir cuánto ahorra antes de pagar, con la fecha en que vence.",
                                              "Guardar el carrito si el pago falla, avisar en segundos si hubo o no cargo y ofrecer otra forma de pago en la misma pantalla."][r - 1],
                          f"REC_{r}_FROM_STUDY": ["Una de cada tres quejas del pago es el precio que cambió entre el anuncio y el carrito.",
                                                    "Una de cada cinco quejas del pago es un cupón anunciado que no se aplicó.",
                                                    "Una de cada ocho quejas del pago es la app que se cerró sin decir si hubo cargo."][r - 1],
                          f"REC_{r}_PRECEDENT": ["Terreno libre: ninguna marca del set lo dice hoy en su anuncio.",
                                                 "Una tienda del set lo hace en temporada de ofertas y su queja de cupón baja.",
                                                 "Terreno libre: nadie avisa hoy en la misma pantalla si el cargo pasó."][r - 1]})
        elif fid == "brand-cards":
            brands = BRANDS if var != "2" else BRANDS[:2]
            title = ("Marca A pierde en el pago; Marca B, en la espera; Marca C, en la devolución" if var != "2"
                     else "Con base chica, la lectura de dos marcas es direccional")
            v.update(GROUP="tiendas en línea", TITLE=title, TOTAL_LABEL="menciones recolectadas",
                     CHART_LABEL="Queja por momento", WHERE_LABEL="Dónde pesa más", CAUSE_LABEL="Lo más citado ahí")
            src_override = fragment("brand-cards").replace("--n:3;", f"--n:{len(brands)};")
            if len(brands) == 2:   # drop the third card of the fragment
                a, b = div_span(src_override, src_override.rindex('<div class="card bcard">'))
                src_override = src_override[:a] + src_override[b:]
            for i, b in enumerate(brands, 1):
                name_html = f'<span class="bname" style="color:{b["color"]}">{b["name"]}</span>'
                if var == "2":
                    name_html += ' <span class="tag met">direccional</span>'
                v.update({f"B{i}_TOTAL": b["total"], f"B{i}_CHART": sn.mini_bars(b["bars"], b["color"], height=200),
                          f"B{i}_WHERE": b["where"], f"B{i}_CAUSE": "".join(tm.chip(c) for c in b["cause"]),
                          f"B{i}_QUOTE_1": b["quote"], f"B{i}_DATE_1": "9 nov 2026", f"B{i}_CTA_1": sn.cta(link(50 + i), lang=LANG),
                          f"__LOGO{i}__": name_html})
        elif fid == "where-to-act":
            v.update(auto_values(fragment("where-to-act")))
            v.update(TITLE="Donde la marca actúa de lleno pesa más de la mitad de la conversación")
            icons = ("brain", "user-badge-check", "group", "map")
        elif fid == "conclusions":
            v.update(BG="bg-dark.png", TITLE="La compra se gana al descubrir y se pierde al pagar y al devolver")
            srcs = ["Conversación", "Conversación", "Búsquedas", "Reseñas", "Conversación", "Búsquedas", "Reseñas", "Conversación"]
            finds = ["Al descubrir, el balance es de <b>+18</b>: el video y la reseña venden.",
                     "En el pago el balance cae a <b>−46</b>; una de cada tres quejas es el precio que cambia.",
                     "Las búsquedas de <b>cupón</b> suben antes de cada temporada de ofertas.",
                     "<b>Marca B</b> pierde en la espera: casi la mitad de su queja es el retraso.",
                     "Devolver es el punto más bajo con base firme: <b>−58</b>.",
                     "Las búsquedas de <b>rastreo</b> doblan a las de devolución.",
                     "<b>Marca C</b> concentra la queja de reembolso de las tres.",
                     "El servicio tiene base chica: su <b>−70</b> es direccional."]
            dos = ["Llevar el video al anuncio.", "Precio final desde el anuncio.", "Publicar el cupón antes del pico.",
                   "Avisar cada paso del envío.", "Reembolso con fecha.", "Rastreo visible sin entrar a la app.",
                   "Plazo de reembolso escrito.", "Medirlo en la siguiente fase."]
            proof = ["journey", "chapter-dashboard", "mx-map", "brand-cards", "journey", "mx-map", "brand-cards", "journey"]
            for i in range(1, 9):
                v.update({f"C{i}_COLOR": conc_color[srcs[i - 1]], f"C{i}_SOURCE": srcs[i - 1], f"C{i}_FINDING": finds[i - 1],
                          f"C{i}_DO": dos[i - 1], f"C{i}_LINK": sn.cta("#" + pid(proof[i - 1]), kind="page", lang=LANG)})
            icons = sum(([{"Conversación": "chat-lines", "Búsquedas": "search", "Reseñas": "star"}[s], "arrow-right"] for s in srcs), [])
        elif fid == "closing-light":
            v.update(BG=f"bg-{page[name]:02d}.png", STATEMENT="La compra se gana al descubrir y se cuida en el pago.",
                     NEXT="La siguiente fase mide cuánto cambia la intención cuando el precio final se dice antes.",
                     CONTACT=("Partner × noisia" if partner else "hola@noisia.ai · noisia.ai"))
        if fid == "mx-map":
            html = mx_slide(v)
        else:
            src = src_override or fragment(fid)
            if fid == "three-readings" and var == "4":
                src = four_readings(src)
                v.update({"R4_FIGURE": "9%", "R4_BASE": BASES_R[3], "R4_TITLE": TITLES_R[3],
                          "R4_MEANS": MEANS[3], "R4_LAYER": "Personal",
                          "R4_LAYER_DESC": "lo que cuesta", "R4_QUOTE_1": READ_QUOTES[11], "R4_DATE_1": "7 oct 2026", "R4_LINK_1": link(32),
                          "R4_QUOTE_2": READ_QUOTES[15], "R4_DATE_2": "1 nov 2026", "R4_LINK_2": link(52)})
                v["TITLE"] = "Cuatro causas del pago, de la más citada a la menos"
            if fid == "brand-cards":
                for i in range(1, 4):
                    src = re.sub(r'<img src="assets/logos/\{\{B%d_LOGO\}\}" alt="\{\{B%d_NAME\}\}" style="height:\{\{B%d_LOGO_H\}\}px;">' % (i, i, i),
                                 "{{__LOGO%d__}}" % i, src)
            html = fill(src, v, icons)
        if fid == "chapter-dashboard":
            html = html.replace('<div class="cslot" data-slot="curva"></div>',
                                f'<div class="cslot" data-slot="curva">{sn.journey_mini(STAGES, highlight=2, width=1040, height=440)}</div>')
            html = dash_bars(html)
        slides.append(html)

    # header: logo to the index on every slide (or the lockup); footer brand line
    deck = "\n".join(slides)
    idx = pid("index")
    if partner:
        lock = sn.lockup("assets/partner-logo.svg", sn.ink_aspect(os.path.join(out, "assets", "partner-logo.svg")), partner, idx)
        deck = deck.replace('<img class="logo" src="logo_norm.svg" alt="Noisia">', lock)
        deck = deck.replace("noisia · social intelligence architects", sn.footer_brand(partner))
    else:
        deck = deck.replace('<img class="logo" src="logo_norm.svg" alt="Noisia">', sn.homelink(idx))
    deck = deck.replace('<section class="slide" data-label', '<section class="slide" id="__ID__" data-label')
    n = [0]

    def ids(m):
        n[0] += 1
        return m.group(0).replace("__ID__", f"p{n[0]:02d}")
    deck = re.sub(r'<section class="slide[^"]*"[^>]*>', lambda m: ids(m) if "__ID__" in m.group(0) else (n.__setitem__(0, n[0] + 1) or m.group(0)), deck)

    head = ('<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n<title>Noisia · componentes de estudio (muestra)</title>\n'
            '<link rel="stylesheet" href="noisia-tokens.css">\n<link rel="stylesheet" href="deck.css">\n'
            '<link rel="stylesheet" href="deck-components.css">\n'
            '<style>deck-stage{width:100vw;height:100vh;display:block}deck-stage section{background:transparent}</style>\n'
            '</head>\n<body>\n<deck-stage class="deck-dense" width="1920" height="1080">\n')
    with open(os.path.join(out, "index.html"), "w", encoding="utf-8") as fh:
        fh.write(head + deck + '\n</deck-stage>\n<script src="deck-stage.js"></script>\n</body>\n</html>\n')

    # backgrounds: one composition per slide, the conclusions on a dark one
    dark_n = page["conclusions"]
    spec = gb.default_spec(total, dark={dark_n})
    for k, s in spec.items():
        name = "bg-dark.png" if k == dark_n else f"bg-{k:02d}.png"
        gb.blob_bg(s).save(os.path.join(out, "assets", name), optimize=True)
    work_files(out)
    tm.save(os.path.join(out, "work", "terms.json"))
    return os.path.join(out, "index.html"), total


BASES_R = ["de las quejas del pago nombran un precio distinto al del anuncio",
           "de las quejas del pago nombran un cupón anunciado que no se aplicó al pagar",
           "de las quejas del pago nombran la app cerrada en el último paso",
           "de las quejas del pago nombran un rechazo sin explicación"]
TITLES_R = ["El precio que cambia entre el anuncio y el carrito", "El cupón que se anuncia en la oferta y no se aplica al pagar",
            "La app que se cae justo en el último paso del pago", "El rechazo del banco que nadie explica"]
MEANS = ["Cuando el número del anuncio no es el del carrito, la queja va a la tienda y no al banco. Se dice en el "
         "momento de pagar, con captura de pantalla, y casi siempre termina en un carrito abandonado. "
         "Pesa más en la gente que compra por primera vez en la tienda.",
         "El cupón que se anuncia y no se aplica se lee como engaño, no como error. La queja nombra la tienda, "
         "repite el código y pide que alguien lo arregle antes de que termine la oferta. Sube en cada "
         "temporada de ofertas y baja en cuanto la oferta termina, sin importar la tienda.",
         "Cuando la app se cierra justo al pagar, la gente no sabe si el cargo pasó. La duda pesa más que la falla: "
         "vuelven a intentar, pagan dos veces o se van a otra tienda. Casi siempre se cuenta desde el "
         "teléfono, con la hora exacta del cargo y la captura del error.",
         "Un rechazo sin explicación se lee como falla de la tienda, aunque venga del banco. La gente pide un "
         "mensaje claro y otra forma de pago en la misma pantalla. Es la causa más chica, pero la que "
         "más veces termina en una compra perdida."]


def four_readings(src):
    """The fragment with a fourth reading: `read3 read4` and the third card repeated as R4."""
    src = src.replace('<div class="read3">', '<div class="read3 read4">')
    a, b = div_span(src, src.rindex('<div class="reading">'))
    return src[:b] + "\n        " + src[a:b].replace("R3_", "R4_") + src[b:]


def div_span(src, start):
    """(start, end) of the <div> that opens at `start`, to its matching </div>."""
    depth, i = 0, start
    for m in re.finditer(r"<div\b|</div>", src[start:]):
        depth += 1 if m.group(0) == "<div" else -1
        if depth == 0:
            return start, start + m.end()
    raise ValueError("div sin cerrar")


def dash_bars(html):
    """The three side panels of the dashboard, as labelled bars (a case builder draws its own)."""
    rows = {"En qué red": [("X", 38), ("Video", 27), ("Reseñas", 21)],
            "Desde dónde se dice": [("Personal", 46), ("Psicológica", 24), ("Social", 20)],
            "Qué se siente": [("Enojo", 41), ("Frustración", 33), ("Alivio", 15)]}
    for label, data in rows.items():
        svg = sn.mini_bars(data, "#008a8a", width=420, height=96, label_w=128)
        html = html.replace(f'<div class="ph">{label}</div>', f'<div class="ph">{label}</div><div class="bcard-chart">{svg}</div>')
    return html


def mx_slide(v):
    vals = {"Ciudad de México": 21, "Estado de México": 14, "Jalisco": 11, "Nuevo León": 9, "Puebla": 5, "Guanajuato": 4,
            "Veracruz": 4, "Yucatán": 3, "Querétaro": 3, "Chihuahua": 2, "Sonora": 2, "Baja California": 2, "Coahuila": 2,
            "Sinaloa": 2, "Michoacán": 2, "Quintana Roo": 2, "Oaxaca": 1, "Chiapas": 1, "Tamaulipas": 2, "Hidalgo": 1,
            "San Luis Potosí": 1, "Aguascalientes": 1, "Morelos": 1, "Tabasco": 1, "Guerrero": 1, "Durango": 1}
    svg = sn.mx_map(vals, labels=["Ciudad de México", "Jalisco", "Nuevo León"], fmt=lambda x: f"{x}%")
    top = sorted(vals.items(), key=lambda kv: -kv[1])[:6]
    legend = "".join(f'<i style="background:{c}"></i>' for c in sn.SEQ_TEAL)
    rows = sn.mini_bars(top, "#008a8a", width=520, height=300, label_w=180)
    return f'''<section class="slide" id="{v["SLIDE_ID"]}" data-label="Por estado">
  <div class="atmos plain"></div><img class="bg" src="assets/bg-{v["FOOTER_NN"]}.png" alt="">
  <div class="frame">
    <div class="slide-header"><div class="left"><img class="logo" src="logo_norm.svg" alt="Noisia"></div><div class="right"><span>{v["HEADER_RIGHT"]}</span></div></div>
    <div class="mid">
      <h2 class="hl">Tres estados juntan casi la mitad de la conversación con estado</h2>
      <div style="display:grid;grid-template-columns:2fr 1fr;gap:40px;align-items:center;">
        <div class="mxmap">{svg}</div>
        <div class="card" style="padding:20px 24px;"><div class="ph">Parte de la conversación con estado</div><div class="bcard-chart">{rows}</div>
          <div class="mxmap-legend" style="margin-top:14px;"><span>menos</span>{legend}<span>más</span></div></div>
      </div>
    </div>
    <div class="slide-footer with-note"><span class="fnote">{sn.icon("map-pin")}<span>{v["FOOTNOTE"]} El 38% de las publicaciones trae su estado.</span></span><span>{v["FOOTER_NN"]} / {v["FOOTER_TOTAL"]}</span></div>
  </div>
</section>'''


def work_files(out):
    w = os.path.join(out, "work")
    with open(os.path.join(out, "PLAN.md"), "w", encoding="utf-8") as fh:
        fh.write("# Plan · estudio de muestra del kit\n\nMétodo: Triggers & Barriers, dirección × capa "
                 "(psicológica, personal, social y cultural). Datos de muestra, sin corpus real.\n")
    corpus = {"queries": [{"id": "categoria", "total": TOTAL, "analysis": 12000,
                           "by_network": {"x": [30000, 8000], "youtube": [10200, 2500], "reddit": [8000, 1500]}}],
              "exports": [{"query": "categoria", "version": "total", "rows": TOTAL}],
              "funnel": {"collected": TOTAL, "unique": 45100, "analysed": 4200},
              "network_note": "Muestra del kit: el video baja con el ancla en el texto propio porque lo dicho está en el video."}
    json.dump(corpus, open(os.path.join(w, "corpus.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    with open(os.path.join(w, "fuente-citas.txt"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(QUOTES + READ_QUOTES + [s["quote"] for s in STAGES if s.get("quote")] + [b["quote"] for b in BRANDS]) + "\n")
    # the brand totals are cuts of the collected conversation (one brand each), not a sample
    qa = {"args": {"check-quotes": ["--source", "work/fuente-citas.txt"],
                   "leak-check": ["--allow-counts", ";".join(b["total"] for b in BRANDS)]}}
    json.dump(qa, open(os.path.join(w, "qa.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("out")
    ap.add_argument("--cobrand", action="store_true")
    ap.add_argument("--pdf", action="store_true")
    a = ap.parse_args(argv)
    out = os.path.abspath(a.out)
    index, total = build(out, a.cobrand)
    print(f"study-demo: {total} slides en {index}")
    if a.pdf:
        r = subprocess.run(["node", os.path.join(B, "build-pdf.mjs"), index, os.path.join(out, "deck.pdf")])
        return r.returncode
    return 0


if __name__ == "__main__":
    sys.exit(main())
